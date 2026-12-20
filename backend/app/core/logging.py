import logging
import time
from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import Response

logger = logging.getLogger("icms.request")


class LoggingMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next) -> Response:
        start_time = time.time()
        client_ip = request.client.host if request.client else "Unknown"

        logger.info("Incoming Request: %s %s from IP: %s", request.method, request.url.path, client_ip)

        try:
            response = await call_next(request)
            process_time = (time.time() - start_time) * 1000
            logger.info(
                "Completed Request: %s %s - Status: %s - Time: %.2fms",
                request.method,
                request.url.path,
                response.status_code,
                process_time,
            )
            return response
        except Exception as exc:
            process_time = (time.time() - start_time) * 1000
            logger.error(
                "Failed Request: %s %s - Exception: %s - Time: %.2fms",
                request.method,
                request.url.path,
                type(exc).__name__,
                process_time,
            )
            raise
