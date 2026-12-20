from datetime import datetime, timedelta, timezone
import hashlib
import logging
import threading
import uuid
from typing import Any, Optional

import bcrypt
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
import jwt
from jwt import ExpiredSignatureError, InvalidTokenError

from app.core.config import settings

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")

logger = logging.getLogger("icms.security")

ADMIN_ROLES = ("super_admin", "admin")
STAFF_ROLES = ("super_admin", "admin", "faculty")

# Safe column projections — never query password_hash or face_embedding unless explicitly needed for auth
SAFE_USER_SELECT = (
    "id, ic_number, full_name, email, mobile, avatar_url, role_id, "
    "is_active, is_profile_completed, must_change_password, last_login, created_at, updated_at"
)
SAFE_STUDENT_SELECT = (
    "id, user_id, department, year, semester, section, mentor_name, team_id, "
    "resume_url, resume_data, linkedin_url, github_url, portfolio_url, skills, bio, "
    "achievements, certifications, created_at, updated_at"
)
BASE_STUDENT_SELECT = (
    "id, user_id, department, year, semester, mentor_name, team_id, "
    "resume_url, created_at, updated_at"
)

_SENSITIVE_FIELDS = {"password_hash", "face_embedding"}

# Thread-safe in-memory token revocation cache (key -> expiry epoch) + user session cutoff
_blacklist_lock = threading.Lock()
_token_blacklist: dict[str, int] = {}
_user_revoked_before: dict[int, int] = {}

# Dummy bcrypt hash used to equalize login timing when IC number is unknown
DUMMY_PASSWORD_HASH = bcrypt.hashpw(
    b"TimingProtectionDummyPassword!99", bcrypt.gensalt(rounds=12)
).decode("utf-8")


def get_role_name(user: Optional[dict]) -> str:
    """Extract normalized role name from a user dict."""
    if not isinstance(user, dict):
        return ""
    role_info = user.get("role")
    if isinstance(role_info, list) and role_info:
        return str(role_info[0].get("name") or "")
    if isinstance(role_info, dict):
        return str(role_info.get("name") or "")
    if isinstance(role_info, str):
        return role_info
    return ""


def strip_sensitive_fields(data: Any) -> Any:
    """Recursively remove password hashes and stored biometric embeddings from API payloads."""
    if isinstance(data, list):
        return [strip_sensitive_fields(item) for item in data]
    if isinstance(data, dict):
        return {
            k: strip_sensitive_fields(v)
            for k, v in data.items()
            if k not in _SENSITIVE_FIELDS
        }
    return data


def hash_password(password: str) -> str:
    """Hash a password with bcrypt (cost 12), enforcing bcrypt's 72-byte input limit."""
    encoded = password.encode("utf-8")
    if len(encoded) > 72:
        raise ValueError("Password must not exceed 72 bytes")
    return bcrypt.hashpw(encoded, bcrypt.gensalt(rounds=12)).decode("utf-8")


def verify_password(plain_password: str, hashed_password: Optional[str]) -> bool:
    """Constant-time bcrypt password verification."""
    if not plain_password or not hashed_password:
        return False
    encoded = plain_password.encode("utf-8")
    if len(encoded) > 72:
        return False
    try:
        return bcrypt.checkpw(encoded, hashed_password.encode("utf-8"))
    except Exception:
        return False


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    now = datetime.now(timezone.utc)
    expire = now + (
        expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    to_encode.update(
        {
            "iat": int(now.timestamp()),
            "exp": int(expire.timestamp()),
            "jti": uuid.uuid4().hex,
            "type": "access",
        }
    )
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def create_refresh_token(data: dict) -> str:
    to_encode = data.copy()
    now = datetime.now(timezone.utc)
    expire = now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
    to_encode.update(
        {
            "iat": int(now.timestamp()),
            "exp": int(expire.timestamp()),
            "jti": uuid.uuid4().hex,
            "type": "refresh",
        }
    )
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(
            token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM]
        )
    except ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token has expired",
            headers={"WWW-Authenticate": "Bearer"},
        )
    except InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        )


def _token_key(token: str, payload: Optional[dict] = None) -> tuple[str, int]:
    if payload is None:
        try:
            payload = jwt.decode(
                token,
                settings.SECRET_KEY,
                algorithms=[settings.ALGORITHM],
                options={"verify_exp": False},
            )
        except Exception:
            payload = {}
    jti = payload.get("jti")
    exp = int(payload.get("exp") or (datetime.now(timezone.utc).timestamp() + 86400 * 7))
    key = str(jti) if jti else hashlib.sha256(token.encode("utf-8")).hexdigest()
    return key, exp


def _prune_expired_blacklist(now_ts: int) -> None:
    expired = [k for k, exp in _token_blacklist.items() if exp <= now_ts]
    for k in expired:
        del _token_blacklist[k]


def blacklist_token(token: str) -> None:
    """Revoke an access or refresh token in memory and persist to Supabase if available."""
    if not token:
        return
    key, exp = _token_key(token)
    now_ts = int(datetime.now(timezone.utc).timestamp())
    with _blacklist_lock:
        _prune_expired_blacklist(now_ts)
        _token_blacklist[key] = exp

    try:
        from app.core.supabase import get_supabase

        supabase = get_supabase()
        exp_iso = datetime.fromtimestamp(exp, tz=timezone.utc).isoformat()
        supabase.table("revoked_tokens").upsert(
            {"jti": key, "expires_at": exp_iso}, on_conflict="jti"
        ).execute()
    except Exception:
        # Graceful fallback if migration 015 has not been applied yet
        pass


def is_token_blacklisted(token: str, payload: Optional[dict] = None) -> bool:
    key, _ = _token_key(token, payload)
    now_ts = int(datetime.now(timezone.utc).timestamp())
    with _blacklist_lock:
        _prune_expired_blacklist(now_ts)
        if key in _token_blacklist:
            return True

    try:
        from app.core.supabase import get_supabase

        supabase = get_supabase()
        res = supabase.table("revoked_tokens").select("jti").eq("jti", key).limit(1).execute()
        if res.data:
            with _blacklist_lock:
                _token_blacklist[key] = now_ts + 3600
            return True
    except Exception:
        pass

    return False


def revoke_user_sessions(user_id: int) -> None:
    """Invalidate all tokens issued for user_id prior to the current second."""
    now_dt = datetime.now(timezone.utc)
    now_ts = int(now_dt.timestamp())
    with _blacklist_lock:
        _user_revoked_before[user_id] = now_ts

    try:
        from app.core.supabase import get_supabase

        supabase = get_supabase()
        supabase.table("users").update(
            {"tokens_valid_after": now_dt.isoformat()}
        ).eq("id", user_id).execute()
    except Exception:
        pass


def is_token_issued_before_revocation(user_id: int, payload: dict, user_row: Optional[dict] = None) -> bool:
    iat = payload.get("iat")
    if iat is None:
        return False
    try:
        iat_ts = int(iat)
    except (TypeError, ValueError):
        return True

    with _blacklist_lock:
        cutoff = _user_revoked_before.get(user_id)
    if cutoff and iat_ts < cutoff:
        return True

    if user_row and user_row.get("tokens_valid_after"):
        try:
            dt = datetime.fromisoformat(str(user_row["tokens_valid_after"]).replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            if iat_ts < int(dt.timestamp()):
                return True
        except Exception:
            pass
    return False


def get_current_user(token: str = Depends(oauth2_scheme)):
    from app.core.supabase import get_supabase

    payload = decode_token(token)
    if payload.get("type") != "access":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token type"
        )

    if is_token_blacklisted(token, payload):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Token has been revoked"
        )

    user_id = payload.get("sub")
    if user_id is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token payload"
        )

    supabase = get_supabase()
    try:
        try:
            uid = int(user_id)
        except ValueError:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token payload"
            )

        res = (
            supabase.table("users")
            .select(f"{SAFE_USER_SELECT}, role:roles(id, name)")
            .eq("id", uid)
            .execute()
        )

        if not res.data:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found"
            )

        user = res.data[0]

        if is_token_issued_before_revocation(uid, payload, user):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session expired due to security update. Please sign in again.",
            )

        if user.get("is_active") is not True:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN, detail="User account is deactivated"
            )

        # Normalize role from list to dict if PostgREST returns a list
        role_info = user.get("role")
        if isinstance(role_info, list) and role_info:
            user["role"] = role_info[0]
            role_info = user["role"]

        role_name = role_info.get("name") if isinstance(role_info, dict) else None

        if role_name == "student":
            try:
                student_res = (
                    supabase.table("students")
                    .select(SAFE_STUDENT_SELECT)
                    .eq("user_id", uid)
                    .execute()
                )
            except Exception as e:
                logger.warning(
                    "Extended student profile lookup failed; retrying base columns: %s",
                    type(e).__name__,
                )
                student_res = (
                    supabase.table("students")
                    .select(BASE_STUDENT_SELECT)
                    .eq("user_id", uid)
                    .execute()
                )
            user["student"] = student_res.data

        user["is_active"] = bool(user.get("is_active", False))
        user["is_profile_completed"] = bool(user.get("is_profile_completed", False))
        user["must_change_password"] = bool(user.get("must_change_password", False))

        return strip_sensitive_fields(user)
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Authentication lookup failed: %s", type(e).__name__)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Authentication service unavailable",
        )


def require_roles(*allowed_roles: str):
    """Dependency factory for role-based access control."""

    def role_checker(current_user: dict = Depends(get_current_user)):
        role_name = get_role_name(current_user)
        if role_name and role_name in allowed_roles:
            return current_user

        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied. Insufficient permissions.",
        )

    return role_checker
