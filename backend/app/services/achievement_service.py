import logging
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field, field_validator

from app.core.exceptions import BusinessLogicError, NotFoundError, ValidationError
from app.core.sanitization import sanitize_optional_text, sanitize_text, validate_safe_url
from app.core.supabase import get_supabase

logger = logging.getLogger("icms.achievements")


class AchievementCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=255)
    description: Optional[str] = None
    issuer: Optional[str] = None
    issue_date: Optional[str] = Field(None, max_length=32)
    certificate_url: Optional[str] = None

    @field_validator("title")
    @classmethod
    def check_title(cls, v: str) -> str:
        res = sanitize_text(v, max_length=255, allow_newlines=False)
        if not res or len(res) < 2:
            raise ValueError("Title is required")
        return res

    @field_validator("description")
    @classmethod
    def check_desc(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=2000)

    @field_validator("issuer")
    @classmethod
    def check_issuer(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=255, allow_newlines=False)

    @field_validator("certificate_url")
    @classmethod
    def check_url(cls, v: Optional[str]) -> Optional[str]:
        return validate_safe_url(v)


class AchievementUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=2, max_length=255)
    description: Optional[str] = None
    issuer: Optional[str] = None
    issue_date: Optional[str] = Field(None, max_length=32)
    certificate_url: Optional[str] = None

    @field_validator("title", "issuer")
    @classmethod
    def check_short(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=255, allow_newlines=False)

    @field_validator("description")
    @classmethod
    def check_desc(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=2000)

    @field_validator("certificate_url")
    @classmethod
    def check_url(cls, v: Optional[str]) -> Optional[str]:
        return validate_safe_url(v)


def create_achievement(req: AchievementCreate, current_user: dict) -> Dict[str, Any]:
    supabase = get_supabase()

    student_res = supabase.table("students").select("id").eq("user_id", current_user["id"]).execute()
    if not student_res.data:
        raise NotFoundError("Student record not found.")
    student_id = student_res.data[0]["id"]

    new_achievement = {
        "student_id": student_id,
        "title": req.title,
        "description": req.description,
        "issuer": req.issuer,
        "issue_date": req.issue_date,
        "certificate_url": req.certificate_url,
        "status": "Pending",
    }

    res = supabase.table("student_achievements").insert(new_achievement).execute()
    if not res.data:
        raise BusinessLogicError("Failed to save achievement.")

    try:
        supabase.table("notifications").insert(
            {
                "user_id": current_user["id"],
                "title": "Submission Received",
                "message": f"Your achievement/certification '{req.title}' has been submitted and is pending review.",
                "notification_type": "info",
            }
        ).execute()
    except Exception as exc:
        logger.warning("Could not create achievement submission notification: %s", type(exc).__name__)

    return res.data[0]


def list_my_achievements(current_user: dict) -> List[Dict[str, Any]]:
    supabase = get_supabase()

    student_res = supabase.table("students").select("id").eq("user_id", current_user["id"]).execute()
    if not student_res.data:
        raise NotFoundError("Student record not found.")
    student_id = student_res.data[0]["id"]

    res = (
        supabase.table("student_achievements")
        .select(
            "id, student_id, title, description, issuer, issue_date, certificate_url, "
            "status, rejection_reason, created_at, reviewed_by, reviewed_at"
        )
        .eq("student_id", student_id)
        .order("created_at", desc=True)
        .execute()
    )
    if res.data is None:
        return []
    if not isinstance(res.data, list):
        logger.error("Achievement list returned an unexpected response type: %s", type(res.data).__name__)
        raise BusinessLogicError("Achievement service returned an invalid response.", status_code=500)
    return res.data


def list_public_approved_achievements(limit: int = 12) -> List[Dict[str, Any]]:
    """Return only approved, non-identifying achievement fields for the public showcase."""
    supabase = get_supabase()
    res = (
        supabase.table("student_achievements")
        .select("id, title, description, issuer, issue_date, reviewed_at")
        .eq("status", "Approved")
        .order("reviewed_at", desc=True)
        .limit(limit)
        .execute()
    )
    return res.data or []


def update_achievement(
    achievement_id: int, req: AchievementUpdate, current_user: dict
) -> Dict[str, Any]:
    supabase = get_supabase()

    student_res = supabase.table("students").select("id").eq("user_id", current_user["id"]).execute()
    if not student_res.data:
        raise NotFoundError("Student record not found.")
    student_id = student_res.data[0]["id"]

    existing = (
        supabase.table("student_achievements")
        .select("*")
        .eq("id", achievement_id)
        .eq("student_id", student_id)
        .execute()
    )
    if not existing.data:
        raise NotFoundError("Achievement not found.")

    if existing.data[0]["status"] != "Pending":
        raise ValidationError("Cannot edit a submission that is already reviewed.")

    update_data = {k: v for k, v in req.model_dump(exclude_unset=True).items() if v is not None}
    if not update_data:
        return existing.data[0]

    res = (
        supabase.table("student_achievements")
        .update(update_data)
        .eq("id", achievement_id)
        .eq("student_id", student_id)
        .execute()
    )
    if not res.data:
        raise NotFoundError("Achievement not found.")
    return res.data[0]


def delete_achievement(achievement_id: int, current_user: dict) -> None:
    supabase = get_supabase()

    student_res = supabase.table("students").select("id").eq("user_id", current_user["id"]).execute()
    if not student_res.data:
        raise NotFoundError("Student record not found.")
    student_id = student_res.data[0]["id"]

    existing = (
        supabase.table("student_achievements")
        .select("*")
        .eq("id", achievement_id)
        .eq("student_id", student_id)
        .execute()
    )
    if not existing.data:
        raise NotFoundError("Achievement not found.")

    if existing.data[0]["status"] != "Pending":
        raise ValidationError("Cannot delete a submission that is already reviewed.")

    res = (
        supabase.table("student_achievements")
        .delete()
        .eq("id", achievement_id)
        .eq("student_id", student_id)
        .execute()
    )
    if not res.data:
        raise NotFoundError("Achievement not found.")

