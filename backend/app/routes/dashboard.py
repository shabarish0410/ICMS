from datetime import datetime, timezone
from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from app.core.security import ADMIN_ROLES, STAFF_ROLES, get_current_user, get_role_name, require_roles
from app.core.supabase import get_supabase
from app.services import dashboard_service

router = APIRouter(prefix="/api/dashboard", tags=["Dashboard"])


@router.get("/active-attendance-sessions")
def active_attendance_sessions(current_user: dict = Depends(get_current_user)):
    """Fetch active attendance sessions (omits teacher GPS coordinates for students)."""
    supabase = get_supabase()
    now = datetime.now(timezone.utc).isoformat()
    role = get_role_name(current_user)

    if role in STAFF_ROLES:
        response = (
            supabase.table("attendance_sessions")
            .select("*")
            .eq("is_active", True)
            .gte("expires_at", now)
            .order("created_at", desc=True)
            .execute()
        )
        return response.data or []

    # Students only see safe fields (no faculty_id, no gps_latitude/gps_longitude)
    response = (
        supabase.table("attendance_sessions")
        .select("id, subject_name, section, is_active, created_at, expires_at, gps_radius")
        .eq("is_active", True)
        .gte("expires_at", now)
        .order("created_at", desc=True)
        .execute()
    )
    sessions = response.data or []

    student_list = current_user.get("student") or []
    student_section = ""
    if isinstance(student_list, list) and student_list:
        student_section = (student_list[0].get("section") or "").strip()
    elif isinstance(student_list, dict):
        student_section = (student_list.get("section") or "").strip()

    if student_section:
        sessions = [
            s for s in sessions
            if not (s.get("section") or "").strip() or (s.get("section") or "").strip() == student_section
        ]
    return sessions


@router.get("/my-active-attendance-session")
def my_active_attendance_session(current_user: dict = Depends(require_roles(*STAFF_ROLES))):
    """Fetch active attendance session for the current admin/faculty."""
    supabase = get_supabase()
    now = datetime.now(timezone.utc).isoformat()
    response = (
        supabase.table("attendance_sessions")
        .select("*")
        .eq("faculty_id", current_user["id"])
        .eq("is_active", True)
        .gte("expires_at", now)
        .order("created_at", desc=True)
        .limit(1)
        .execute()
    )
    if response.data:
        return response.data[0]
    return None


@router.get("/admin")
def admin_dashboard(current_user: dict = Depends(require_roles(*ADMIN_ROLES))):
    """Admin dashboard analytics."""
    data = dashboard_service.admin_dashboard(current_user)
    return JSONResponse(content=data, headers={"Cache-Control": "no-store, private"})


@router.get("/student")
def student_dashboard(current_user: dict = Depends(get_current_user)):
    """Student's personal dashboard data."""
    return dashboard_service.student_dashboard(current_user)


@router.get("/charts/project-status")
def project_status_chart(current_user: dict = Depends(require_roles(*ADMIN_ROLES))):
    """Project status distribution."""
    data = dashboard_service.project_status_chart(current_user)
    return JSONResponse(content=data, headers={"Cache-Control": "no-store, private"})


@router.get("/charts/department-distribution")
def department_chart(current_user: dict = Depends(require_roles(*ADMIN_ROLES))):
    """Department distribution."""
    data = dashboard_service.department_chart(current_user)
    return JSONResponse(content=data, headers={"Cache-Control": "no-store, private"})
