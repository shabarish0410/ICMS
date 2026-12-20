from datetime import datetime, timezone
import logging
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, field_validator

from app.core.exceptions import BusinessLogicError, NotFoundError, ValidationError
from app.core.sanitization import sanitize_optional_text
from app.core.security import strip_sensitive_fields
from app.core.supabase import get_supabase

logger = logging.getLogger("icms.admin_achievements")


class AchievementReview(BaseModel):
    status: str
    rejection_reason: Optional[str] = None

    @field_validator("rejection_reason")
    @classmethod
    def check_reason(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=1000)


def list_all_achievements(status: Optional[str], current_user: dict) -> List[Dict[str, Any]]:
    supabase = get_supabase()

    query = supabase.table("student_achievements").select(
        "*, student:students(id, user_id, user:users(id, full_name, ic_number, email))"
    )

    if status:
        query = query.eq("status", status)

    res = query.order("created_at", desc=True).execute()
    return strip_sensitive_fields(res.data or [])


def review_achievement(
    achievement_id: int, req: AchievementReview, current_user: dict
) -> Dict[str, Any]:
    if req.status not in ["Approved", "Rejected"]:
        raise ValidationError("Invalid status. Must be 'Approved' or 'Rejected'.")

    if req.status == "Rejected" and not req.rejection_reason:
        raise ValidationError("Rejection reason is mandatory when rejecting.")

    supabase = get_supabase()

    existing = (
        supabase.table("student_achievements")
        .select("*, student:students(user_id)")
        .eq("id", achievement_id)
        .execute()
    )

    if not existing.data:
        raise NotFoundError("Achievement not found.")

    update_data = {
        "status": req.status,
        "rejection_reason": req.rejection_reason if req.status == "Rejected" else None,
        "reviewed_by": current_user["id"],
        "reviewed_at": datetime.now(timezone.utc).isoformat(),
    }

    res = supabase.table("student_achievements").update(update_data).eq("id", achievement_id).execute()
    if not res.data:
        raise BusinessLogicError("Failed to update achievement status.", status_code=500)

    student_user_id = existing.data[0]["student"]["user_id"]
    title = existing.data[0]["title"]

    notification_msg = f"Your submission '{title}' has been {req.status.lower()}."
    if req.status == "Rejected":
        notification_msg += f" Reason: {req.rejection_reason}"

    try:
        supabase.table("notifications").insert(
            {
                "user_id": student_user_id,
                "title": f"Submission {req.status}",
                "message": notification_msg,
                "notification_type": "info" if req.status == "Approved" else "warning",
            }
        ).execute()
    except Exception as exc:
        logger.warning("Could not create achievement review notification: %s", type(exc).__name__)

    return res.data[0]
