from datetime import datetime, timedelta, timezone
import logging
from typing import Any, Dict, Optional

from app.core.config import settings
from app.core.exceptions import (
    BusinessLogicError,
    NotFoundError,
    PermissionDeniedError,
    ValidationError,
)
from app.core.security import (
    DUMMY_PASSWORD_HASH,
    SAFE_USER_SELECT,
    blacklist_token,
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    is_token_blacklisted,
    is_token_issued_before_revocation,
    revoke_user_sessions,
    strip_sensitive_fields,
    verify_password,
)
from app.core.sms import send_otp_sms
from app.core.supabase import get_supabase
from app.schemas import RegisterRequest
from app.services.email_service import send_email
from app.utils.otp import generate_otp

logger = logging.getLogger("icms.auth")


def _parse_datetime(dt_str: str) -> datetime:
    dt = datetime.fromisoformat(dt_str.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def _can_expose_demo_otp() -> bool:
    return (
        settings.DEBUG
        and settings.ENABLE_DEMO_OTP
        and (settings.SMS_PROVIDER or "").strip().lower() == "mock"
    )


def authenticate_user(ic_number: str, password: str) -> Dict[str, Any]:
    """Authenticate user with constant-time password verification and active check."""
    supabase = get_supabase()

    res = (
        supabase.table("users")
        .select("id, ic_number, password_hash, is_active, is_profile_completed, must_change_password, role:roles(name)")
        .eq("ic_number", ic_number)
        .execute()
    )
    if not res.data:
        # Equalize timing so unknown IC numbers do not return faster than wrong passwords
        verify_password(password, DUMMY_PASSWORD_HASH)
        logger.warning("Login failed: invalid credentials.")
        raise PermissionDeniedError("Invalid IC Number or password")

    user_data = res.data[0]

    if not verify_password(password, user_data.get("password_hash")):
        logger.warning("Login failed: password verification failed.")
        raise PermissionDeniedError("Invalid IC Number or password")

    if user_data.get("is_active") is not True:
        logger.warning("Login failed: account deactivated.")
        raise PermissionDeniedError("Account is deactivated")

    now = datetime.now(timezone.utc).isoformat()
    supabase.table("users").update({"last_login": now}).eq("id", user_data["id"]).execute()

    role_info = user_data.get("role")
    if isinstance(role_info, list) and role_info:
        role_info = role_info[0]
    role_name = role_info.get("name") if isinstance(role_info, dict) else "student"

    access_token = create_access_token({"sub": str(user_data["id"]), "role": role_name})
    refresh_token = create_refresh_token({"sub": str(user_data["id"])})

    face_registered = None
    if role_name == "student":
        try:
            student_res = (
                supabase.table("students")
                .select("face_registered:face_register")
                .eq("user_id", user_data["id"])
                .execute()
            )
            if student_res.data:
                face_registered = bool(student_res.data[0].get("face_registered", False))
        except Exception as e:
            logger.warning("Could not fetch face_registered status: %s", type(e).__name__)

    logger.info("Login successful for user_id=%s", user_data["id"])

    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "is_profile_completed": bool(user_data.get("is_profile_completed")),
        "must_change_password": bool(user_data.get("must_change_password")),
        "face_registered": face_registered,
    }


def complete_user_profile(
    user_id: int, full_name: str, email: str, mobile: str, avatar_url: Optional[str]
) -> Dict[str, Any]:
    """Mark a user profile as complete after verifying uniqueness."""
    supabase = get_supabase()

    existing_email = (
        supabase.table("users").select("id").eq("email", email).neq("id", user_id).execute()
    )
    if existing_email.data:
        raise ValidationError("Email is already registered")

    existing_mobile = (
        supabase.table("users").select("id").eq("mobile", mobile).neq("id", user_id).execute()
    )
    if existing_mobile.data:
        raise ValidationError("Mobile number is already registered")

    update_data: Dict[str, Any] = {
        "full_name": full_name,
        "email": email,
        "mobile": mobile,
        "is_profile_completed": True,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    if avatar_url:
        update_data["avatar_url"] = avatar_url

    res = supabase.table("users").update(update_data).eq("id", user_id).execute()
    if not res.data:
        raise BusinessLogicError("Failed to update profile")

    supabase.table("activity_logs").insert(
        {
            "user_id": user_id,
            "action": "profile_completed",
            "entity_type": "user",
            "entity_id": user_id,
        }
    ).execute()

    final = (
        supabase.table("users")
        .select(f"{SAFE_USER_SELECT}, role:roles(id, name, description)")
        .eq("id", user_id)
        .execute()
    )
    return strip_sensitive_fields(final.data[0])


def request_change_password_otp(user_id: int) -> Dict[str, Any]:
    """Request email OTP for changing password."""
    supabase = get_supabase()
    res = supabase.table("users").select("email").eq("id", user_id).execute()
    if not res.data:
        raise NotFoundError("User not found")

    email = (res.data[0].get("email") or "").strip()
    if not email:
        raise ValidationError(
            "User does not have a registered email address. Please add your email before changing your password."
        )

    identifier = f"change_pwd_{user_id}"
    now = datetime.now(timezone.utc)
    otp_res = supabase.table("otp_verifications").select("*").eq("mobile", identifier).execute()

    if otp_res.data:
        otp_record = otp_res.data[0]
        created_at = _parse_datetime(otp_record["created_at"])
        if now - created_at < timedelta(seconds=60):
            cooldown_left = 60 - int((now - created_at).total_seconds())
            raise BusinessLogicError(
                f"Please wait {cooldown_left} seconds before requesting a new OTP.",
                status_code=429,
            )

    otp = generate_otp()
    expires_at = (now + timedelta(minutes=5)).isoformat()
    otp_data = {
        "mobile": identifier,
        "otp_hash": hash_password(otp),
        "attempts": 0,
        "expires_at": expires_at,
        "created_at": now.isoformat(),
    }

    if otp_res.data:
        supabase.table("otp_verifications").update(otp_data).eq("mobile", identifier).execute()
    else:
        supabase.table("otp_verifications").insert(otp_data).execute()

    html = (
        "<div style='font-family:Arial'><h2>Password Change Verification OTP</h2>"
        f"<p>Your verification code is:</p><h1 style='color:#2563eb'>{otp}</h1>"
        "<p>Valid for 5 minutes. If you did not request this, secure your account immediately.</p></div>"
    )
    sent = send_email(
        to_email=email,
        subject="Spark ICMS — Password Change Verification OTP",
        html=html,
    )

    if not sent:
        supabase.table("otp_verifications").delete().eq("mobile", identifier).execute()
        raise BusinessLogicError(
            "Failed to send verification OTP email. Please verify email service configuration."
        )

    response: Dict[str, Any] = {
        "message": "Verification OTP sent to your registered email address"
    }
    if _can_expose_demo_otp():
        response["demo_otp"] = otp
    return response


def _verify_otp_record(identifier: str, otp: str, consume: bool) -> None:
    supabase = get_supabase()
    otp_res = supabase.table("otp_verifications").select("*").eq("mobile", identifier).execute()
    if not otp_res.data:
        raise ValidationError("Invalid or expired OTP")

    otp_record = otp_res.data[0]
    now = datetime.now(timezone.utc)
    expires_at = _parse_datetime(otp_record["expires_at"])

    if now > expires_at:
        supabase.table("otp_verifications").delete().eq("mobile", identifier).execute()
        raise ValidationError("OTP has expired")

    attempts = int(otp_record.get("attempts") or 0)
    if attempts >= 3:
        supabase.table("otp_verifications").delete().eq("mobile", identifier).execute()
        raise ValidationError("Maximum OTP verification attempts exceeded. Please request a new OTP.")

    if not verify_password(otp, otp_record["otp_hash"]):
        new_attempts = attempts + 1
        if new_attempts >= 3:
            supabase.table("otp_verifications").delete().eq("mobile", identifier).execute()
            raise ValidationError("Maximum OTP verification attempts exceeded. Please request a new OTP.")
        supabase.table("otp_verifications").update({"attempts": new_attempts}).eq(
            "mobile", identifier
        ).execute()
        raise ValidationError(f"Invalid OTP. {3 - new_attempts} attempts remaining.")

    if consume:
        supabase.table("otp_verifications").delete().eq("mobile", identifier).execute()


def verify_change_password_otp_only(user_id: int, otp: str) -> None:
    """Verify the user's OTP without consuming it, enforcing max attempts."""
    _verify_otp_record(f"change_pwd_{user_id}", otp, consume=False)


def change_user_password(user_id: int, new_password: str, otp: str) -> None:
    """Change user password and invalidate existing sessions."""
    _verify_otp_record(f"change_pwd_{user_id}", otp, consume=True)

    supabase = get_supabase()
    supabase.table("users").update(
        {
            "password_hash": hash_password(new_password),
            "must_change_password": False,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
    ).eq("id", user_id).execute()

    revoke_user_sessions(user_id)


def refresh_user_token(refresh_token: str) -> Dict[str, Any]:
    """Rotate refresh token and issue a new access token if user is active and unrevoked."""
    supabase = get_supabase()
    payload = decode_token(refresh_token)

    if payload.get("type") != "refresh":
        raise PermissionDeniedError("Invalid refresh token")

    if is_token_blacklisted(refresh_token, payload):
        raise PermissionDeniedError("Refresh token has been revoked")

    try:
        user_id = int(payload.get("sub"))
    except (TypeError, ValueError):
        raise PermissionDeniedError("Invalid refresh token")

    res = (
        supabase.table("users")
        .select(f"{SAFE_USER_SELECT}, role:roles(name)")
        .eq("id", user_id)
        .execute()
    )
    if not res.data:
        raise NotFoundError("User not found")

    user = res.data[0]
    if user.get("is_active") is not True:
        raise PermissionDeniedError("Account is deactivated")

    if is_token_issued_before_revocation(user_id, payload, user):
        raise PermissionDeniedError("Session expired. Please sign in again.")

    # Single-use refresh token rotation
    blacklist_token(refresh_token)

    role_info = user.get("role")
    if isinstance(role_info, list) and role_info:
        role_info = role_info[0]
    role_name = role_info.get("name") if isinstance(role_info, dict) else "student"

    access_token = create_access_token({"sub": str(user["id"]), "role": role_name})
    new_refresh = create_refresh_token({"sub": str(user["id"])})

    return {
        "access_token": access_token,
        "refresh_token": new_refresh,
        "is_profile_completed": bool(user.get("is_profile_completed")),
        "must_change_password": bool(user.get("must_change_password")),
    }


def process_forgot_password(ic_number: str, method: str = "email") -> Dict[str, Any]:
    """Send a password reset OTP via email without leaking account existence."""
    generic_msg = "If the account exists and has a registered email address, a reset OTP has been sent"
    supabase = get_supabase()
    res = (
        supabase.table("users")
        .select("id, email, is_active")
        .eq("ic_number", ic_number)
        .execute()
    )

    if not res.data or res.data[0].get("is_active") is not True:
        return {"message": generic_msg}

    user = res.data[0]
    email = (user.get("email") or "").strip()
    if not email:
        return {"message": generic_msg}

    identifier = f"reset_{ic_number}"
    now = datetime.now(timezone.utc)

    existing_otp = supabase.table("otp_verifications").select("*").eq("mobile", identifier).execute()
    if existing_otp.data:
        created_at = _parse_datetime(existing_otp.data[0]["created_at"])
        if now - created_at < timedelta(seconds=60):
            cooldown_left = 60 - int((now - created_at).total_seconds())
            raise BusinessLogicError(
                f"Please wait {cooldown_left} seconds before requesting a new OTP.",
                status_code=429,
            )

    otp = generate_otp()
    expires_at = (now + timedelta(minutes=10)).isoformat()
    otp_data = {
        "mobile": identifier,
        "otp_hash": hash_password(otp),
        "expires_at": expires_at,
        "attempts": 0,
        "created_at": now.isoformat(),
    }

    if existing_otp.data:
        supabase.table("otp_verifications").update(otp_data).eq("id", existing_otp.data[0]["id"]).execute()
    else:
        supabase.table("otp_verifications").insert(otp_data).execute()

    html = (
        "<div style='font-family:Arial'><h2>Password Reset OTP</h2>"
        f"<p>Your OTP is:</p><h1 style='color:#2563eb'>{otp}</h1>"
        "<p>This OTP is valid for 10 minutes. If you did not request a reset, you can ignore this email.</p></div>"
    )
    sent = send_email(to_email=email, subject="Spark ICMS — Password Reset OTP", html=html)

    if not sent:
        supabase.table("otp_verifications").delete().eq("mobile", identifier).execute()
        return {"message": generic_msg}

    return {"message": generic_msg}


def verify_password_reset_otp(ic_number: str, otp: str, new_password: str) -> None:
    """Verify reset OTP (with strict attempt limit), reset password, and revoke sessions."""
    supabase = get_supabase()
    res = supabase.table("users").select("id, is_active").eq("ic_number", ic_number).execute()
    if not res.data or res.data[0].get("is_active") is not True:
        raise ValidationError("Invalid IC Number or OTP")

    user = res.data[0]
    _verify_otp_record(f"reset_{ic_number}", otp, consume=True)

    supabase.table("users").update(
        {
            "password_hash": hash_password(new_password),
            "must_change_password": False,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
    ).eq("id", user["id"]).execute()

    revoke_user_sessions(user["id"])


def request_registration_otp(mobile: str) -> Dict[str, Any]:
    """Request OTP for student registration."""
    supabase = get_supabase()
    if supabase.table("users").select("id").eq("mobile", mobile).execute().data:
        raise ValidationError("Mobile number is already registered")

    identifier = f"reg_{mobile}"
    now = datetime.now(timezone.utc)
    otp_res = supabase.table("otp_verifications").select("*").eq("mobile", identifier).execute()

    if otp_res.data:
        otp_record = otp_res.data[0]
        created_at = _parse_datetime(otp_record["created_at"])
        time_elapsed = now - created_at
        if time_elapsed < timedelta(seconds=60):
            cooldown_left = 60 - int(time_elapsed.total_seconds())
            raise BusinessLogicError(
                f"Please wait {cooldown_left} seconds before requesting a new OTP.",
                status_code=429,
            )

    otp = generate_otp()
    expires_at = (now + timedelta(minutes=5)).isoformat()
    otp_data = {
        "mobile": identifier,
        "otp_hash": hash_password(otp),
        "attempts": 0,
        "expires_at": expires_at,
        "created_at": now.isoformat(),
    }

    if otp_res.data:
        supabase.table("otp_verifications").update(otp_data).eq("mobile", identifier).execute()
    else:
        supabase.table("otp_verifications").insert(otp_data).execute()

    if not send_otp_sms(mobile, otp):
        supabase.table("otp_verifications").delete().eq("mobile", identifier).execute()
        raise BusinessLogicError("Failed to dispatch SMS OTP. Please configure an SMS provider.")

    response: Dict[str, Any] = {"message": "OTP sent successfully"}
    if _can_expose_demo_otp():
        response["demo_otp"] = otp
    return response


def register_new_student(req: RegisterRequest) -> Dict[str, Any]:
    """Verify OTP and register new student user."""
    supabase = get_supabase()

    if supabase.table("users").select("id").eq("ic_number", req.ic_number).execute().data:
        raise ValidationError("IC Number is already registered")
    if supabase.table("users").select("id").eq("email", req.email).execute().data:
        raise ValidationError("Email is already registered")
    if supabase.table("users").select("id").eq("mobile", req.mobile).execute().data:
        raise ValidationError("Mobile number is already registered")

    _verify_otp_record(f"reg_{req.mobile}", req.otp, consume=True)

    role_res = supabase.table("roles").select("id").eq("name", "student").execute()
    if not role_res.data:
        raise BusinessLogicError("Student role not found")
    role_id = role_res.data[0]["id"]

    now = datetime.now(timezone.utc)
    new_user = {
        "ic_number": req.ic_number,
        "password_hash": hash_password(req.password),
        "full_name": req.full_name,
        "email": req.email,
        "mobile": req.mobile,
        "role_id": role_id,
        "is_active": True,
        "is_profile_completed": False,
        "must_change_password": False,
        "last_login": now.isoformat(),
    }

    user_insert = supabase.table("users").insert(new_user).execute()
    user_id = user_insert.data[0]["id"]

    new_student = {
        "user_id": user_id,
        "department": "Computer Science",
        "year": 1,
        "semester": 1,
    }
    supabase.table("students").insert(new_student).execute()

    supabase.table("activity_logs").insert(
        {
            "user_id": user_id,
            "action": "register",
            "entity_type": "user",
            "entity_id": user_id,
            "details": {"method": "mobile_otp"},
        }
    ).execute()

    access_token = create_access_token({"sub": str(user_id), "role": "student"})
    refresh_token = create_refresh_token({"sub": str(user_id)})

    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "is_profile_completed": False,
        "must_change_password": False,
    }
