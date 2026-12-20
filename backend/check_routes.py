"""Run from backend with python check_routes.py. No external connections."""
import collections
from pathlib import Path
from datetime import timedelta
import logging
import os
import re
import secrets
import socket
from unittest.mock import patch

os.environ.update(SECRET_KEY=secrets.token_hex(32), DEBUG="false",
                  ENABLE_DEMO_OTP="false", RATE_LIMIT_ENABLED="false",
                  SUPABASE_URL="https://example.invalid", SUPABASE_SERVICE_KEY="dummy",
                  TRUSTED_HOSTS="localhost")
logging.disable(logging.CRITICAL)

from fastapi.testclient import TestClient
from app.main import app

from app.core.security import create_access_token, create_refresh_token, decode_token
from fastapi import HTTPException

claims = {"sub": "1"}
assert decode_token(create_access_token(claims))["type"] == "access"
assert decode_token(create_refresh_token(claims))["type"] == "refresh"
try:
    decode_token(create_access_token(claims, timedelta(seconds=-60)))
except HTTPException as exc:
    assert exc.status_code == 401
else:
    raise AssertionError("Expired token accepted")

public_posts = {
    "/api/auth/" + action for action in (
        "login", "refresh", "forgot-password", "verify-otp",
        "register/request-otp", "register",
    )
}
counts = collections.Counter()
failures = []
with TestClient(app, base_url="http://localhost", raise_server_exceptions=False) as client:
    with patch.object(socket.socket, "connect", side_effect=AssertionError("offline")):
        for path, operations in app.openapi()["paths"].items():
            for method in operations:
                url = re.sub(r"{[^}]+}", "1", path)
                response = client.request(method, url, follow_redirects=False)
                status = response.status_code
                counts[status] += 1
                if status not in (401, 403):
                    print(method, path, status)
                expected = 401
                if path in ("/", "/api/health") and method in ("get", "head"):
                    expected = 200
                elif method == "post" and path in public_posts:
                    expected = 422
                elif method == "get" and path == "/api/attendance/session/{session_id}":
                    expected = 400  # ID 1 is not a UUID
                if status != expected:
                    failures.append((method, path, status, expected))
print(counts)
source = (Path(__file__).resolve().parents[1] / "frontend/src/services/api.ts").read_text(encoding="utf8")
paths = app.openapi()["paths"]
calls = re.findall(r"""api\.(get|post|put|patch|delete)\(\s*['"`](/[^'"`]+)""", source)
errors = []
for method, template in calls:
    sample = "/api" + re.sub(r"\$\{[^}]*\}", "1", template.split("?")[0])
    matching = [p for p in paths if re.fullmatch(re.sub(r"{[^}]+}", "[^/]+", p), sample)]
    if not any(method in paths[p] for p in matching):
        errors.append((method, sample))
print(len(calls), "client calls, unmatched:", errors)
if failures or errors or not calls:
    raise SystemExit(f"Unexpected responses: {failures}, unmatched calls: {errors}")
