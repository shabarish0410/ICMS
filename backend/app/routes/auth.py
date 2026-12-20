from typing import Optional
from fastapi import APIRouter, Body, Depends
from app.core.security import blacklist_token, get_current_user, oauth2_scheme, strip_sensitive_fields
from app.schemas import (
    ChangePasswordRequest,
    CompleteProfileRequest,
    ForgotPasswordRequest,
    LoginRequest,
    RefreshRequest,
    RegisterRequest,
    RequestOTPRequest,
    TokenResponse,
    UserOut,
    VerifyOTPOnlyRequest,
    VerifyOTPRequest,
)
from app.services import auth_service

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


@router.post("/login", response_model=TokenResponse)
def login(req: LoginRequest):
    """Authenticate user with IC Number and password."""
    return auth_service.authenticate_user(req.ic_number, req.password)


@router.get("/me", response_model=dict)
def get_me(current_user: dict = Depends(get_current_user)):
    """Get current authenticated user's profile."""
    return {
        "success": True,
        "user": strip_sensitive_fields(current_user),
    }


@router.put("/complete-profile", response_model=UserOut)
def complete_profile(
    req: CompleteProfileRequest,
    current_user: dict = Depends(get_current_user),
):
    """Complete user profile on first login."""
    return auth_service.complete_user_profile(
        user_id=current_user["id"],
        full_name=req.full_name,
        email=str(req.email),
        mobile=req.mobile,
        avatar_url=req.avatar_url,
    )


@router.post("/change-password/request-otp")
def request_change_password_otp(
    current_user: dict = Depends(get_current_user),
):
    """Request OTP for changing password."""
    return auth_service.request_change_password_otp(current_user["id"])


@router.post("/change-password/verify-otp")
def verify_change_password_otp(
    req: VerifyOTPOnlyRequest,
    current_user: dict = Depends(get_current_user),
):
    """Verify OTP for changing password before submitting new password."""
    auth_service.verify_change_password_otp_only(current_user["id"], req.otp)
    return {"message": "OTP verified successfully"}


@router.put("/change-password")
def change_password(
    req: ChangePasswordRequest,
    current_user: dict = Depends(get_current_user),
):
    """Change password (required on first login)."""
    auth_service.change_user_password(current_user["id"], req.new_password, req.otp)
    return {"message": "Password changed successfully"}


@router.post("/refresh", response_model=TokenResponse)
def refresh_token(req: RefreshRequest):
    """Refresh access token using single-use refresh token rotation."""
    return auth_service.refresh_user_token(req.refresh_token)


@router.post("/forgot-password")
def forgot_password(req: ForgotPasswordRequest):
    """Request password reset OTP."""
    return auth_service.process_forgot_password(req.ic_number, req.method)


@router.post("/verify-otp")
def verify_otp(req: VerifyOTPRequest):
    """Verify OTP and reset password."""
    auth_service.verify_password_reset_otp(req.ic_number, req.otp, req.new_password)
    return {"message": "Password reset successfully"}


@router.post("/logout")
def logout(
    req: Optional[RefreshRequest] = Body(default=None),
    token: str = Depends(oauth2_scheme),
    current_user: dict = Depends(get_current_user),
):
    """Logout current user by revoking their access token and optional refresh token."""
    blacklist_token(token)
    if req and req.refresh_token:
        blacklist_token(req.refresh_token)
    return {"message": "Successfully logged out"}


# ─── Public Student Registration & OTP ────────────────────────────────────────

@router.post("/register/request-otp")
def request_otp(req: RequestOTPRequest):
    """Generate and send SMS OTP for registration."""
    return auth_service.request_registration_otp(req.mobile)


@router.post("/register", response_model=TokenResponse)
def register_student(req: RegisterRequest):
    """Verify OTP and register new student user."""
    return auth_service.register_new_student(req)
