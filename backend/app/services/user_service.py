from datetime import datetime, timezone
from typing import Any, Dict, List

from app.core.exceptions import (
    BusinessLogicError,
    NotFoundError,
    PermissionDeniedError,
    ValidationError,
)
from app.core.sanitization import escape_postgrest_like
from app.core.security import (
    ADMIN_ROLES,
    SAFE_USER_SELECT,
    get_role_name,
    hash_password,
    revoke_user_sessions,
    strip_sensitive_fields,
)
from app.core.supabase import get_supabase
from app.schemas import AdminUserCreate, UserUpdate


def list_roles(current_user: dict) -> List[Dict[str, Any]]:
    supabase = get_supabase()
    res = supabase.table("roles").select("id, name, description").order("id").execute()
    caller_role = get_role_name(current_user)
    if caller_role != "super_admin":
        return [r for r in (res.data or []) if r.get("name") != "super_admin"]
    return res.data or []


def list_users(page: int, size: int, search: str, role: str, current_user: dict) -> Dict[str, Any]:
    supabase = get_supabase()
    query = supabase.table("users").select(
        f"{SAFE_USER_SELECT}, role:roles(id, name, description)", count="exact"
    )

    if search:
        safe_search = escape_postgrest_like(search)
        if safe_search:
            query = query.or_(f"full_name.ilike.%{safe_search}%,email.ilike.%{safe_search}%")
    if role:
        role_res = supabase.table("roles").select("id").eq("name", role).execute()
        if role_res.data:
            role_id = role_res.data[0]["id"]
            query = query.eq("role_id", role_id)
        else:
            return {"items": [], "total": 0, "page": page, "size": size}

    res = query.range((page - 1) * size, page * size - 1).execute()
    users = strip_sensitive_fields(res.data or [])
    total = res.count if res.count is not None else 0

    return {
        "items": users,
        "total": total,
        "page": page,
        "size": size,
    }


def get_user(user_id: int, current_user: dict) -> Dict[str, Any]:
    caller_role = get_role_name(current_user)
    if current_user["id"] != user_id and caller_role not in ADMIN_ROLES:
        raise PermissionDeniedError("Access denied")

    supabase = get_supabase()
    res = (
        supabase.table("users")
        .select(f"{SAFE_USER_SELECT}, role:roles(id, name, description)")
        .eq("id", user_id)
        .execute()
    )

    if not res.data:
        raise NotFoundError("User not found")
    return strip_sensitive_fields(res.data[0])


def update_user(user_id: int, data: UserUpdate, current_user: dict) -> Dict[str, Any]:
    caller_role = get_role_name(current_user)
    is_admin = caller_role in ADMIN_ROLES
    if current_user["id"] != user_id and not is_admin:
        raise PermissionDeniedError("Access denied")

    supabase = get_supabase()
    existing = (
        supabase.table("users")
        .select("id, role:roles(name)")
        .eq("id", user_id)
        .execute()
    )
    if not existing.data:
        raise NotFoundError("User not found")

    target_role = get_role_name(existing.data[0])
    if target_role == "super_admin" and caller_role != "super_admin":
        raise PermissionDeniedError("Only super_admin can modify a super_admin account")

    update_data = data.model_dump(exclude_unset=True)

    # Prevent horizontal/vertical privilege escalation via mass assignment
    if not is_admin:
        if "role_id" in update_data or "is_active" in update_data:
            raise PermissionDeniedError("You are not allowed to modify role or active status")
        allowed_self_fields = {"full_name", "email", "mobile", "avatar_url"}
        update_data = {k: v for k, v in update_data.items() if k in allowed_self_fields}
    else:
        if "role_id" in update_data and update_data["role_id"] is not None:
            role_res = supabase.table("roles").select("id, name").eq("id", update_data["role_id"]).execute()
            if not role_res.data:
                raise ValidationError("Invalid role_id")
            new_role_name = role_res.data[0]["name"]
            if new_role_name == "super_admin" and caller_role != "super_admin":
                raise PermissionDeniedError("Only super_admin can assign the super_admin role")

    if "email" in update_data and update_data["email"]:
        dup = supabase.table("users").select("id").eq("email", str(update_data["email"])).neq("id", user_id).execute()
        if dup.data:
            raise ValidationError("Email already registered")
        update_data["email"] = str(update_data["email"])

    if "mobile" in update_data and update_data["mobile"]:
        dup = supabase.table("users").select("id").eq("mobile", update_data["mobile"]).neq("id", user_id).execute()
        if dup.data:
            raise ValidationError("Mobile number already registered")

    update_data["updated_at"] = datetime.now(timezone.utc).isoformat()
    supabase.table("users").update(update_data).eq("id", user_id).execute()

    if update_data.get("is_active") is False or "role_id" in update_data:
        revoke_user_sessions(user_id)

    final_res = (
        supabase.table("users")
        .select(f"{SAFE_USER_SELECT}, role:roles(id, name, description)")
        .eq("id", user_id)
        .execute()
    )
    return strip_sensitive_fields(final_res.data[0])


def delete_user(user_id: int, current_user: dict) -> None:
    if current_user["id"] == user_id:
        raise ValidationError("You cannot deactivate your own account")

    supabase = get_supabase()
    existing = (
        supabase.table("users")
        .select("id, role:roles(name)")
        .eq("id", user_id)
        .execute()
    )
    if not existing.data:
        raise NotFoundError("User not found")

    if get_role_name(existing.data[0]) == "super_admin" and get_role_name(current_user) != "super_admin":
        raise PermissionDeniedError("Only super_admin can deactivate a super_admin account")

    supabase.table("users").update({"is_active": False}).eq("id", user_id).execute()
    revoke_user_sessions(user_id)

    supabase.table("activity_logs").insert(
        {
            "user_id": current_user["id"],
            "action": "user_deactivated",
            "entity_type": "user",
            "entity_id": user_id,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
    ).execute()


def create_admin_user(data: AdminUserCreate, current_user: dict) -> Dict[str, Any]:
    caller_role = get_role_name(current_user)
    if data.role_name == "super_admin" and caller_role != "super_admin":
        raise PermissionDeniedError("Only super_admin can create a super_admin account")

    supabase = get_supabase()

    role_res = supabase.table("roles").select("id").eq("name", data.role_name).execute()
    if not role_res.data:
        raise ValidationError("Requested role not found in the database")
    resolved_role_id = role_res.data[0]["id"]

    if supabase.table("users").select("id").eq("ic_number", data.ic_number).execute().data:
        raise ValidationError("IC Number already registered")
    if supabase.table("users").select("id").eq("email", str(data.email)).execute().data:
        raise ValidationError("Email already registered")
    if supabase.table("users").select("id").eq("mobile", data.mobile).execute().data:
        raise ValidationError("Mobile number already registered")

    new_user = {
        "ic_number": data.ic_number,
        "password_hash": hash_password(data.password),
        "full_name": data.full_name,
        "email": str(data.email),
        "mobile": data.mobile,
        "role_id": resolved_role_id,
        "is_active": True,
        "is_profile_completed": True,
        "must_change_password": True,
    }

    res = supabase.table("users").insert(new_user).execute()
    if not res.data:
        raise BusinessLogicError("Failed to create user", status_code=500)

    user_id = res.data[0]["id"]

    supabase.table("activity_logs").insert(
        {
            "user_id": current_user["id"],
            "action": "admin_user_created",
            "entity_type": "user",
            "entity_id": user_id,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
    ).execute()

    final = (
        supabase.table("users")
        .select(f"{SAFE_USER_SELECT}, role:roles(id, name, description)")
        .eq("id", user_id)
        .execute()
    )
    return strip_sensitive_fields(final.data[0])


def restore_user(user_id: int, current_user: dict) -> None:
    supabase = get_supabase()
    existing = (
        supabase.table("users")
        .select("id, role:roles(name)")
        .eq("id", user_id)
        .execute()
    )
    if not existing.data:
        raise NotFoundError("User not found")

    if get_role_name(existing.data[0]) == "super_admin" and get_role_name(current_user) != "super_admin":
        raise PermissionDeniedError("Only super_admin can restore a super_admin account")

    supabase.table("users").update({"is_active": True}).eq("id", user_id).execute()
