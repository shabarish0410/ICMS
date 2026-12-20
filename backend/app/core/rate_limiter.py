from collections import defaultdict, deque
import threading
import time
from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse, Response

from app.core.config import settings


# Route prefixes subject to stricter anti-brute-force limits
_AUTH_RATE_PREFIXES = (
    "/api/auth/login",
    "/api/auth/forgot-password",
    "/api/auth/verify-otp",
    "/api/auth/register",
    "/api/auth/change-password",
    "/api/auth/refresh",
)
_HEAVY_RATE_PREFIXES = (
    "/api/uploads",
    "/api/students/bulk-import",
    "/api/teams/bulk-import",
    "/api/exports",
)


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._last_cleanup = time.monotonic()

    def check(self, key: str, limit: int, window_seconds: int = 60) -> tuple[bool, int, int]:
        now = time.monotonic()
        cutoff = now - window_seconds

        with self._lock:
            dq = self._hits[key]
            while dq and dq[0] <= cutoff:
                dq.popleft()

            remaining = max(0, limit - len(dq))
            if len(dq) >= limit:
                retry_after = max(1, int(dq[0] + window_seconds - now) + 1)
                return False, 0, retry_after

            dq.append(now)
            remaining = max(0, limit - len(dq))

            # Periodically prune idle keys to bound memory
            if now - self._last_cleanup > 300:
                stale = [k for k, v in self._hits.items() if not v or v[-1] <= cutoff]
                for k in stale:
                    del self._hits[k]
                self._last_cleanup = now

            return True, remaining, 0


rate_limiter = SlidingWindowRateLimiter()


def _extract_client_ip(request: Request) -> str:
    # Prefer the rightmost X-Forwarded-For entry appended by the reverse proxy,
    # falling back to the direct socket peer address.
    xff = request.headers.get("x-forwarded-for", "")
    if xff:
        parts = [p.strip() for p in xff.split(",") if p.strip()]
        if parts:
            return parts[-1]
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


class RateLimitMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next) -> Response:
        if not settings.RATE_LIMIT_ENABLED or request.method == "OPTIONS":
            return await call_next(request)

        path = request.url.path
        if path in ("/", "/api/health"):
            return await call_next(request)

        client_ip = _extract_client_ip(request)

        if any(path.startswith(p) for p in _AUTH_RATE_PREFIXES):
            tier, limit = "auth", 10
        elif any(path.startswith(p) for p in _HEAVY_RATE_PREFIXES):
            tier, limit = "heavy", 20
        else:
            tier, limit = "api", 120

        allowed, remaining, retry_after = rate_limiter.check(f"{tier}:{client_ip}", limit, 60)
        if not allowed:
            return JSONResponse(
                status_code=429,
                content={"detail": "Too many requests. Please slow down and try again shortly."},
                headers={
                    "Retry-After": str(retry_after),
                    "X-RateLimit-Limit": str(limit),
                    "X-RateLimit-Remaining": "0",
                },
            )

        response = await call_next(request)
        response.headers["X-RateLimit-Limit"] = str(limit)
        response.headers["X-RateLimit-Remaining"] = str(remaining)
        return response
