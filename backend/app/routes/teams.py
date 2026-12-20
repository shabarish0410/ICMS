import math
from fastapi import APIRouter, Depends, File, Query, UploadFile
from app.core.config import settings
from app.core.exceptions import ValidationError
from app.core.security import ADMIN_ROLES, get_current_user, require_roles
from app.schemas import PaginatedResponse, TeamCreate, TeamOut, TeamUpdate
from app.services import team_service

router = APIRouter(prefix="/api/teams", tags=["Teams"])


@router.get("", response_model=PaginatedResponse)
def list_teams(
    page: int = Query(1, ge=1),
    size: int = Query(20, ge=1, le=200),
    search: str = Query("", max_length=100),
    current_user: dict = Depends(get_current_user),
):
    """List teams (Admin: all teams; Student: own team only)."""
    result = team_service.list_teams(page, size, search, current_user)
    return PaginatedResponse(
        items=result["items"],
        total=result["total"],
        page=result["page"],
        size=result["size"],
        pages=math.ceil(result["total"] / result["size"]) if result["total"] else 0,
    )


@router.get("/{team_id}", response_model=TeamOut)
def get_team(
    team_id: int,
    current_user: dict = Depends(get_current_user),
):
    return team_service.get_team(team_id, current_user)


@router.post("", response_model=TeamOut, status_code=201)
def create_team(
    req: TeamCreate,
    current_user: dict = Depends(require_roles(*ADMIN_ROLES)),
):
    return team_service.create_team(req, current_user)


@router.post("/bulk-import")
async def bulk_import_teams(
    file: UploadFile = File(...),
    current_user: dict = Depends(require_roles(*ADMIN_ROLES)),
):
    """Import teams via CSV/Excel/PDF upload."""
    filename = (file.filename or "").lower()
    if not filename.endswith((".csv", ".xlsx", ".pdf")):
        raise ValidationError("Only CSV, Excel (.xlsx), or PDF files are allowed.")

    contents = await file.read()
    max_bytes = min(settings.MAX_FILE_SIZE, 20 * 1024 * 1024)
    if len(contents) > max_bytes:
        raise ValidationError(f"File too large. Maximum size is {max_bytes // 1024 // 1024} MB.")
    return team_service.bulk_import_teams(contents, filename, current_user)


@router.put("/{team_id}", response_model=TeamOut)
def update_team(
    team_id: int,
    req: TeamUpdate,
    current_user: dict = Depends(require_roles(*ADMIN_ROLES)),
):
    return team_service.update_team(team_id, req, current_user)


@router.delete("/{team_id}")
def delete_team(
    team_id: int,
    current_user: dict = Depends(require_roles(*ADMIN_ROLES)),
):
    team_service.delete_team(team_id, current_user)
    return {"message": "Team deleted successfully"}


@router.get("/{team_id}/members")
def get_team_members(
    team_id: int,
    current_user: dict = Depends(get_current_user),
):
    return team_service.get_team_members(team_id, current_user)
