from contextlib import asynccontextmanager
import logging
import os

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import Response

from app.core.config import settings
from app.core.exceptions import ICMSException
from app.core.logging import LoggingMiddleware
from app.core.rate_limiter import RateLimitMiddleware
from app.routes import (
    achievements,
    admin_achievements,
    announcements,
    attendance,
    auth,
    dashboard,
    events,
    exports,
    forms,
    meetings,
    notifications,
    projects,
    students,
    teams,
    uploads,
    users,
    weekly_reports,
)

logging.basicConfig(
    level=logging.DEBUG if settings.DEBUG else logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger("icms")


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next) -> Response:
        response = await call_next(request)
        path = request.url.path

        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(self), geolocation=(self), microphone=(), payment=()"
        response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
        response.headers["Cross-Origin-Resource-Policy"] = "cross-origin"

        if not (settings.DEBUG and path in ("/docs", "/redoc", "/openapi.json")):
            response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"

        if not settings.DEBUG:
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"

        if path.startswith(("/api/auth", "/api/users")):
            response.headers["Cache-Control"] = "no-store, private"

        return response


@asynccontextmanager
async def lifespan(app: FastAPI):
    from app.core.supabase import get_supabase

    try:
        get_supabase()
        logger.info("Connected to Supabase REST client.")
    except Exception as e:
        logger.warning("Supabase connection issue: %s", type(e).__name__)

    yield


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="Spark Innovation Center API",
    lifespan=lifespan,
    docs_url="/docs" if settings.DEBUG else None,
    redoc_url="/redoc" if settings.DEBUG else None,
    openapi_url="/openapi.json" if settings.DEBUG else None,
)

# Middlewares execute in reverse registration order; CORS stays outermost
app.add_middleware(LoggingMiddleware)
app.add_middleware(RateLimitMiddleware)
app.add_middleware(SecurityHeadersMiddleware)

if "*" not in settings.trusted_hosts_list:
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.trusted_hosts_list)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "Origin"],
    max_age=600,
)

os.makedirs(settings.UPLOAD_DIR, exist_ok=True)


@app.exception_handler(ICMSException)
async def icms_exception_handler(request: Request, exc: ICMSException):
    logger.warning("ICMS EXCEPTION | Path: %s | Status: %s | %s", request.url.path, exc.status_code, exc.message)
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.message})


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.exception("GLOBAL EXCEPTION | Path: %s", request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Internal Server Error"})


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    if exc.status_code in (401, 404):
        logger.debug("HTTP EXCEPTION | Path: %s | Status: %s", request.url.path, exc.status_code)
    else:
        logger.warning("HTTP EXCEPTION | Path: %s | Status: %s", request.url.path, exc.status_code)
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})


# Register routers
app.include_router(auth.router)
app.include_router(students.router)
app.include_router(teams.router)
app.include_router(projects.router)
app.include_router(events.router)
app.include_router(dashboard.router)
app.include_router(notifications.router)
app.include_router(forms.router)
app.include_router(weekly_reports.router)
app.include_router(announcements.router)
app.include_router(meetings.router)
app.include_router(uploads.router)
app.include_router(users.router)
app.include_router(achievements.router)
app.include_router(admin_achievements.router)
app.include_router(exports.router)
app.include_router(attendance.router)


@app.get("/api/health")
def health_check():
    return {"status": "healthy"}


@app.get("/")
@app.head("/")
def root_health_check():
    return {"status": "ok", "message": "ICMS Backend is running"}
