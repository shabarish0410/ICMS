import io
from typing import Any, Dict, List, Optional
import pandas as pd
import pdfplumber

from app.core.exceptions import (
    BusinessLogicError,
    NotFoundError,
    PermissionDeniedError,
    ValidationError,
)
from app.core.sanitization import escape_postgrest_like, sanitize_optional_text
from app.core.security import ADMIN_ROLES, SAFE_USER_SELECT, get_role_name
from app.core.supabase import get_supabase
from app.schemas import TeamCreate, TeamUpdate
from app.utils.actions import broadcast_notification, log_admin_action


def _get_student_team_id(current_user: dict) -> Optional[int]:
    student_data = current_user.get("student")
    if isinstance(student_data, list) and student_data:
        return student_data[0].get("team_id")
    if isinstance(student_data, dict):
        return student_data.get("team_id")
    return None


def list_teams(page: int, size: int, search: str, current_user: dict) -> Dict[str, Any]:
    supabase = get_supabase()
    role = get_role_name(current_user)
    query = supabase.table("teams").select("*", count="exact")

    if role not in ADMIN_ROLES:
        my_team_id = _get_student_team_id(current_user)
        if not my_team_id:
            return {"items": [], "total": 0, "page": page, "size": size}
        query = query.eq("id", my_team_id)

    if search:
        safe_search = escape_postgrest_like(search)
        if safe_search:
            query = query.ilike("name", f"%{safe_search}%")

    res = query.range((page - 1) * size, page * size - 1).execute()
    teams = res.data or []
    total = res.count if res.count is not None else 0

    items = []
    for t in teams:
        member_res = supabase.table("students").select("id", count="exact").eq("team_id", t["id"]).execute()
        t["member_count"] = member_res.count if member_res.count is not None else 0
        items.append(t)

    return {
        "items": items,
        "total": total,
        "page": page,
        "size": size,
    }


def get_team(team_id: int, current_user: dict) -> Dict[str, Any]:
    role = get_role_name(current_user)
    if role not in ADMIN_ROLES and _get_student_team_id(current_user) != team_id:
        raise PermissionDeniedError("Access denied")

    supabase = get_supabase()
    res = supabase.table("teams").select("*").eq("id", team_id).execute()
    if not res.data:
        raise NotFoundError("Team not found")

    team = res.data[0]
    member_res = supabase.table("students").select("id", count="exact").eq("team_id", team["id"]).execute()
    team["member_count"] = member_res.count if member_res.count is not None else 0
    return team


def create_team(req: TeamCreate, current_user: dict) -> Dict[str, Any]:
    supabase = get_supabase()
    existing = supabase.table("teams").select("id").eq("name", req.name).execute()
    if existing.data:
        raise ValidationError("Team name already exists")

    new_team = req.model_dump(exclude={"student_ids"})
    res = supabase.table("teams").insert(new_team).execute()

    if not res.data:
        raise BusinessLogicError("Failed to create team")

    team = res.data[0]

    if req.student_ids:
        if len(req.student_ids) != len(set(req.student_ids)):
            supabase.table("teams").delete().eq("id", team["id"]).execute()
            raise ValidationError("Duplicate students in the selection")

        students_res = (
            supabase.table("students")
            .select("id, team_id, user:users(is_active)")
            .in_("id", req.student_ids)
            .execute()
        )
        found_ids = {s["id"] for s in (students_res.data or [])}
        for s_id in req.student_ids:
            if s_id not in found_ids:
                supabase.table("teams").delete().eq("id", team["id"]).execute()
                raise ValidationError(f"Student ID {s_id} does not exist")
        for s in students_res.data:
            if not (s.get("user") or {}).get("is_active"):
                supabase.table("teams").delete().eq("id", team["id"]).execute()
                raise ValidationError(f"Student ID {s['id']} is not active")
            if s.get("team_id"):
                supabase.table("teams").delete().eq("id", team["id"]).execute()
                raise ValidationError(f"Student ID {s['id']} is already in another team")

        supabase.table("students").update({"team_id": team["id"]}).in_("id", req.student_ids).execute()

    team["member_count"] = len(req.student_ids) if req.student_ids else 0

    log_admin_action(current_user["id"], "create", "teams", team["id"], new_value=team)
    broadcast_notification("Team Created", f"Team '{team['name']}' has been created.")

    return team


def bulk_import_teams(contents: bytes, filename: str, current_user: dict) -> Dict[str, Any]:
    try:
        if filename.endswith(".csv"):
            df = pd.read_csv(io.BytesIO(contents))
        elif filename.endswith(".pdf"):
            with pdfplumber.open(io.BytesIO(contents)) as pdf:
                all_data = []
                for page in pdf.pages:
                    table = page.extract_table()
                    if table:
                        all_data.extend(table)
                if not all_data:
                    raise ValueError("No tabular data found in PDF")
                df = pd.DataFrame(all_data[1:], columns=all_data[0])
        elif filename.endswith(".xlsx"):
            df = pd.read_excel(io.BytesIO(contents))
        else:
            raise ValueError("Unsupported file extension")
    except Exception:
        raise ValidationError("Failed to parse uploaded file. Please verify its format.")

    df.columns = [str(c).strip().lower().replace(" ", "_") for c in df.columns]

    if "name" not in df.columns:
        raise ValidationError("Missing required column: name")
    if len(df) > 2000:
        raise ValidationError("Maximum 2000 teams per import")

    supabase = get_supabase()
    existing_teams_res = supabase.table("teams").select("name").execute()
    existing_names = {t["name"].lower() for t in (existing_teams_res.data or [])}

    success_count = 0
    skipped_count = 0
    errors = []

    for idx, row in df.iterrows():
        try:
            raw_name = str(row["name"]).strip()
            if pd.isna(row["name"]) or raw_name in ("", "nan", "None"):
                errors.append(f"Row {idx + 2}: Team Name is empty")
                continue

            name = sanitize_optional_text(raw_name, max_length=255, allow_newlines=False)
            if not name:
                errors.append(f"Row {idx + 2}: Invalid Team Name")
                continue

            if name.lower() in existing_names:
                skipped_count += 1
                errors.append(f"Row {idx + 2}: Team '{name}' already exists (skipped)")
                continue

            desc = (
                sanitize_optional_text(str(row["description"]), max_length=2000)
                if "description" in row and not pd.isna(row["description"])
                else None
            )
            dept = (
                sanitize_optional_text(str(row["department"]), max_length=100, allow_newlines=False)
                if "department" in row and not pd.isna(row["department"])
                else None
            )
            mentor = (
                sanitize_optional_text(str(row["mentor_name"]), max_length=255, allow_newlines=False)
                if "mentor_name" in row and not pd.isna(row["mentor_name"])
                else None
            )

            new_team = {
                "name": name,
                "description": desc,
                "department": dept,
                "mentor_name": mentor,
            }

            res = supabase.table("teams").insert(new_team).execute()
            if not res.data:
                errors.append(f"Row {idx + 2}: Failed to create team '{name}'")
                continue

            existing_names.add(name.lower())
            success_count += 1

        except Exception as e:
            errors.append(f"Row {idx + 2}: {str(e)}")

    return {
        "message": f"Import complete. Imported {success_count}, Skipped {skipped_count}",
        "success": success_count,
        "skipped": skipped_count,
        "errors": errors[:50],
    }


def update_team(team_id: int, req: TeamUpdate, current_user: dict) -> Dict[str, Any]:
    supabase = get_supabase()
    existing = supabase.table("teams").select("*").eq("id", team_id).execute()
    if not existing.data:
        raise NotFoundError("Team not found")

    update_data = req.model_dump(exclude_unset=True, exclude={"student_ids"})
    if update_data:
        res = supabase.table("teams").update(update_data).eq("id", team_id).execute()
        team = res.data[0]
    else:
        team = existing.data[0]

    if req.student_ids is not None:
        if len(req.student_ids) != len(set(req.student_ids)):
            raise ValidationError("Duplicate students in the selection")

        students_res = (
            supabase.table("students")
            .select("id, team_id, user:users(is_active)")
            .in_("id", req.student_ids)
            .execute()
        )
        found_ids = {s["id"] for s in (students_res.data or [])}
        for s_id in req.student_ids:
            if s_id not in found_ids:
                raise ValidationError(f"Student ID {s_id} does not exist")
        for s in students_res.data:
            if not (s.get("user") or {}).get("is_active"):
                raise ValidationError(f"Student ID {s['id']} is not active")
            if s.get("team_id") and s.get("team_id") != team_id:
                raise ValidationError(f"Student ID {s['id']} is already in another team")

        supabase.table("students").update({"team_id": None}).eq("team_id", team_id).execute()
        if req.student_ids:
            supabase.table("students").update({"team_id": team_id}).in_("id", req.student_ids).execute()

    member_res = supabase.table("students").select("id", count="exact").eq("team_id", team["id"]).execute()
    team["member_count"] = member_res.count if member_res.count is not None else 0

    log_admin_action(current_user["id"], "update", "teams", team["id"], old_value=existing.data[0], new_value=team)
    broadcast_notification("Team Updated", f"Team '{team['name']}' has been updated.")

    return team


def delete_team(team_id: int, current_user: dict) -> None:
    supabase = get_supabase()
    existing = supabase.table("teams").select("*").eq("id", team_id).execute()
    if not existing.data:
        raise NotFoundError("Team not found")

    supabase.table("teams").delete().eq("id", team_id).execute()
    log_admin_action(current_user["id"], "delete", "teams", team_id, old_value=existing.data[0])


def get_team_members(team_id: int, current_user: dict) -> List[Dict[str, Any]]:
    role = get_role_name(current_user)
    if role not in ADMIN_ROLES and _get_student_team_id(current_user) != team_id:
        raise PermissionDeniedError("Access denied")

    supabase = get_supabase()
    res = (
        supabase.table("students")
        .select(f"id, user_id, department, user:users({SAFE_USER_SELECT})")
        .eq("team_id", team_id)
        .execute()
    )

    members = []
    for s in (res.data or []):
        user_info = s.get("user") or {}
        members.append(
            {
                "id": s["id"],
                "user_id": s["user_id"],
                "name": user_info.get("full_name"),
                "ic_number": user_info.get("ic_number"),
                "department": s.get("department"),
            }
        )
    return members
