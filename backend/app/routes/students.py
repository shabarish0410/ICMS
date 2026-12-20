import io
import math
from typing import List
from fastapi import APIRouter, BackgroundTasks, Depends, File, Query, UploadFile
from fastapi.responses import StreamingResponse

from app.core.config import settings
from app.core.exceptions import ValidationError
from app.core.security import ADMIN_ROLES, get_current_user, require_roles
from app.schemas import PaginatedResponse, StudentCreate, StudentOut, StudentUpdate
from app.services import student_service

router = APIRouter(prefix="/api/students", tags=["Students"])


@router.get("", response_model=PaginatedResponse)
def list_students(
    page: int = Query(1, ge=1),
    size: int = Query(20, ge=1, le=200),
    search: str = Query("", max_length=100, description="Search by name or IC number"),
    department: str = Query("", max_length=100, description="Filter by department"),
    team_id: int = Query(None, ge=1, description="Filter by team"),
    current_user: dict = Depends(require_roles(*ADMIN_ROLES)),
):
    """List all students with search and filters (Admin only)."""
    return student_service.list_students(page, size, search, department, team_id)


@router.get("/departments/list")
def list_departments(current_user: dict = Depends(require_roles(*ADMIN_ROLES))):
    """List unique departments."""
    return student_service.list_departments()


@router.get("/available", response_model=PaginatedResponse)
def get_available_students(
    page: int = Query(1, ge=1),
    size: int = Query(50, ge=1, le=200),
    search: str = Query("", max_length=100, description="Search by name, IC, or email"),
    department: str = Query("", max_length=100, description="Filter by department"),
    year: int = Query(None, ge=1, le=5, description="Filter by year"),
    section: str = Query("", max_length=50, description="Filter by section"),
    exclude_assigned: bool = Query(True, description="Exclude students who already have a team"),
    current_user: dict = Depends(require_roles(*ADMIN_ROLES)),
):
    """Get active students for team assignment."""
    return student_service.get_available_students(
        page, size, search, department, year, section, exclude_assigned
    )


@router.get("/profile/self", response_model=StudentOut)
def get_self_profile(current_user: dict = Depends(get_current_user)):
    """Get own student profile (Student only)."""
    return student_service.get_self_profile(current_user)


@router.put("/profile/self", response_model=StudentOut)
def update_self_profile(req: StudentUpdate, current_user: dict = Depends(get_current_user)):
    """Update own profile (Student only)."""
    return student_service.update_self_profile(current_user, req)


@router.get("/import-status/{job_id}")
def get_import_status(job_id: str, current_user: dict = Depends(require_roles(*ADMIN_ROLES))):
    """Poll the status of a background import job."""
    return student_service.get_import_status(job_id)


@router.get("/import-errors/{job_id}")
def download_import_errors(job_id: str, current_user: dict = Depends(require_roles(*ADMIN_ROLES))):
    """Download a CSV of failed rows from a completed import job."""
    csv_str = student_service.prepare_import_errors(job_id)
    safe_job_prefix = "".join(ch for ch in job_id[:8] if ch.isalnum() or ch == "-")
    return StreamingResponse(
        io.BytesIO(csv_str.encode("utf-8")),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="import_errors_{safe_job_prefix}.csv"'},
    )


@router.post("/bulk-import")
async def bulk_import_students(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    current_user: dict = Depends(require_roles(*ADMIN_ROLES)),
):
    """Start a background CSV/Excel/PDF import job."""
    filename = (file.filename or "").lower()
    if not filename.endswith((".csv", ".xlsx", ".pdf")):
        raise ValidationError("Only CSV, Excel (.xlsx), or PDF files are allowed.")

    contents = await file.read()
    max_file_bytes = min(max(settings.MAX_FILE_SIZE, 1), 20 * 1024 * 1024)
    if len(contents) > max_file_bytes:
        raise ValidationError(f"File too large. Maximum size is {max_file_bytes // 1024 // 1024} MB.")

    job_id, count = student_service.initiate_bulk_import(contents, filename, background_tasks)
    return {
        "job_id": job_id,
        "total": count,
        "message": f"Import started for {count} records. Poll /api/students/import-status/{job_id} for progress.",
    }


@router.get("/{student_id}", response_model=StudentOut)
def get_student(student_id: int, current_user: dict = Depends(require_roles(*ADMIN_ROLES))):
    """Get student by ID (Admin only)."""
    return student_service.get_student_by_id(student_id)


@router.post("", response_model=StudentOut, status_code=201)
def create_student(req: StudentCreate, current_user: dict = Depends(require_roles(*ADMIN_ROLES))):
    """Add a new student (Admin only)."""
    return student_service.create_student(req, current_user)


@router.put("/{student_id}", response_model=StudentOut)
def update_student(
    student_id: int, req: StudentUpdate, current_user: dict = Depends(require_roles(*ADMIN_ROLES))
):
    """Update student details (Admin only)."""
    return student_service.admin_update_student(student_id, req)


@router.delete("/bulk/delete")
def bulk_delete_students(
    student_ids: List[int], current_user: dict = Depends(require_roles(*ADMIN_ROLES))
):
    """Bulk delete students and their associated user accounts."""
    count = student_service.bulk_delete_students(student_ids)
    return {"message": f"Successfully deleted {count} students"}


@router.delete("/{student_id}")
def delete_student(student_id: int, current_user: dict = Depends(require_roles(*ADMIN_ROLES))):
    """Delete a student and their user account (Admin only)."""
    student_service.delete_student(student_id)
    return {"message": "Student deleted successfully"}
