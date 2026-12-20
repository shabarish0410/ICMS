from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.core.exceptions import BusinessLogicError, NotFoundError, PermissionDeniedError
from app.core.sanitization import escape_postgrest_like
from app.core.security import ADMIN_ROLES, SAFE_USER_SELECT, get_role_name, strip_sensitive_fields
from app.core.supabase import get_supabase
from app.schemas import ProjectCreate, ProjectUpdate, SubmissionCreate, SubmissionReview


def _get_student_team_id(current_user: dict) -> Optional[int]:
    student_data = current_user.get("student")
    if isinstance(student_data, list) and student_data:
        return student_data[0].get("team_id")
    if isinstance(student_data, dict):
        return student_data.get("team_id")
    return None


def list_projects(page: int, size: int, search: str, status: str, current_user: dict) -> Dict[str, Any]:
    supabase = get_supabase()
    query = supabase.table("projects").select("*, team:teams(*)", count="exact")

    role_name = get_role_name(current_user)
    if role_name not in ADMIN_ROLES:
        team_id = _get_student_team_id(current_user)
        if not team_id:
            return {"items": [], "total": 0, "page": page, "size": size}
        query = query.eq("team_id", team_id)

    if search:
        safe_search = escape_postgrest_like(search)
        if safe_search:
            query = query.ilike("title", f"%{safe_search}%")
    if status:
        query = query.eq("status", status)

    res = query.range((page - 1) * size, page * size - 1).execute()
    return {
        "items": res.data or [],
        "total": res.count if res.count is not None else 0,
        "page": page,
        "size": size,
    }


def get_project(project_id: int, current_user: dict) -> Dict[str, Any]:
    supabase = get_supabase()
    res = supabase.table("projects").select("*, team:teams(*)").eq("id", project_id).execute()
    if not res.data:
        raise NotFoundError("Project not found")

    project = res.data[0]
    role_name = get_role_name(current_user)

    if role_name not in ADMIN_ROLES:
        team_id = _get_student_team_id(current_user)
        if not team_id or project.get("team_id") != team_id:
            raise PermissionDeniedError("Access denied")

    return project


def create_project(req: ProjectCreate, current_user: dict) -> Dict[str, Any]:
    supabase = get_supabase()
    new_proj = req.model_dump()
    if new_proj.get("start_date"):
        new_proj["start_date"] = new_proj["start_date"].isoformat()
    if new_proj.get("end_date"):
        new_proj["end_date"] = new_proj["end_date"].isoformat()

    res = supabase.table("projects").insert(new_proj).execute()
    if not res.data:
        raise BusinessLogicError("Failed to create project")

    project_id = res.data[0]["id"]
    final_res = supabase.table("projects").select("*, team:teams(*)").eq("id", project_id).execute()
    return final_res.data[0]


def update_project(project_id: int, req: ProjectUpdate, current_user: dict) -> Dict[str, Any]:
    supabase = get_supabase()
    existing = supabase.table("projects").select("id").eq("id", project_id).execute()
    if not existing.data:
        raise NotFoundError("Project not found")

    update_data = req.model_dump(exclude_unset=True)
    if update_data.get("end_date"):
        update_data["end_date"] = update_data["end_date"].isoformat()

    supabase.table("projects").update(update_data).eq("id", project_id).execute()

    final_res = supabase.table("projects").select("*, team:teams(*)").eq("id", project_id).execute()
    return final_res.data[0]


def delete_project(project_id: int, current_user: dict) -> None:
    supabase = get_supabase()
    existing = supabase.table("projects").select("id").eq("id", project_id).execute()
    if not existing.data:
        raise NotFoundError("Project not found")

    supabase.table("projects").delete().eq("id", project_id).execute()


def create_submission(project_id: int, req: SubmissionCreate, current_user: dict) -> Dict[str, Any]:
    supabase = get_supabase()
    project_res = supabase.table("projects").select("id, team_id").eq("id", project_id).execute()
    if not project_res.data:
        raise NotFoundError("Project not found")

    role_name = get_role_name(current_user)
    if role_name not in ADMIN_ROLES:
        team_id = _get_student_team_id(current_user)
        if not team_id or project_res.data[0].get("team_id") != team_id:
            raise PermissionDeniedError("You can only submit artifacts for your own team's project")

    new_sub = req.model_dump()
    new_sub["project_id"] = project_id
    new_sub["submitted_by"] = current_user["id"]

    res = supabase.table("project_submissions").insert(new_sub).execute()
    sub_id = res.data[0]["id"]

    final_res = (
        supabase.table("project_submissions")
        .select(f"*, submitter:users({SAFE_USER_SELECT})")
        .eq("id", sub_id)
        .execute()
    )
    return strip_sensitive_fields(final_res.data[0])


def list_submissions(project_id: int, current_user: dict) -> List[Dict[str, Any]]:
    supabase = get_supabase()
    project_res = supabase.table("projects").select("id, team_id").eq("id", project_id).execute()
    if not project_res.data:
        raise NotFoundError("Project not found")

    role_name = get_role_name(current_user)
    if role_name not in ADMIN_ROLES:
        team_id = _get_student_team_id(current_user)
        if not team_id or project_res.data[0].get("team_id") != team_id:
            raise PermissionDeniedError("Access denied")

    res = (
        supabase.table("project_submissions")
        .select(f"*, submitter:users({SAFE_USER_SELECT})")
        .eq("project_id", project_id)
        .order("submitted_at", desc=True)
        .execute()
    )
    return strip_sensitive_fields(res.data or [])


def review_submission(
    project_id: int, submission_id: int, req: SubmissionReview, current_user: dict
) -> Dict[str, Any]:
    supabase = get_supabase()
    existing = (
        supabase.table("project_submissions")
        .select("id")
        .eq("id", submission_id)
        .eq("project_id", project_id)
        .execute()
    )
    if not existing.data:
        raise NotFoundError("Submission not found")

    update_data = {
        "status": req.status,
        "admin_comments": req.admin_comments,
        "reviewed_at": datetime.now(timezone.utc).isoformat(),
    }

    supabase.table("project_submissions").update(update_data).eq("id", submission_id).execute()

    final_res = (
        supabase.table("project_submissions")
        .select(f"*, submitter:users({SAFE_USER_SELECT})")
        .eq("id", submission_id)
        .execute()
    )
    return strip_sensitive_fields(final_res.data[0])
