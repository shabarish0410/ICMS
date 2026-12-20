import getpass
import os
import sys

# Add backend directory to path so we can import app modules
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from app.core.security import hash_password
from app.core.supabase import get_supabase
from app.schemas import validate_ic_number, validate_password


def seed_admin():
    supabase = get_supabase()

    # 1. Ensure baseline roles exist
    roles_res = supabase.table("roles").select("name").execute()
    existing_roles = {r["name"] for r in (roles_res.data or [])}

    for role_name, desc in [
        ("super_admin", "Super administrator access"),
        ("admin", "Administrator access"),
        ("faculty", "Faculty access"),
        ("student", "Student access"),
    ]:
        if role_name not in existing_roles:
            supabase.table("roles").insert({"name": role_name, "description": desc}).execute()

    admin_role_res = supabase.table("roles").select("id").eq("name", "admin").execute()
    admin_role_id = admin_role_res.data[0]["id"]

    ic_number = validate_ic_number(os.getenv("SEED_ADMIN_IC", "IC0000001"))
    admin_res = supabase.table("users").select("id").eq("ic_number", ic_number).execute()
    if admin_res.data:
        print(f"Admin user '{ic_number}' already exists; skipping destructive overwrite.")
        return

    raw_password = os.getenv("SEED_ADMIN_PASSWORD") or getpass.getpass(
        f"Enter initial strong password for admin {ic_number}: "
    )
    password = validate_password(raw_password)

    email = os.getenv("SEED_ADMIN_EMAIL", "admin@spark.edu").strip()
    mobile = os.getenv("SEED_ADMIN_MOBILE", "9876543210").strip()
    full_name = os.getenv("SEED_ADMIN_NAME", "System Administrator").strip()

    new_admin = {
        "ic_number": ic_number,
        "password_hash": hash_password(password),
        "full_name": full_name,
        "email": email,
        "mobile": mobile,
        "role_id": admin_role_id,
        "is_active": True,
        "is_profile_completed": True,
        "must_change_password": True,
    }

    res = supabase.table("users").insert(new_admin).execute()
    if res.data:
        print(f"Admin user '{ic_number}' created successfully (password rotation required on first login).")
    else:
        print("Failed to create admin user.")


if __name__ == "__main__":
    seed_admin()
