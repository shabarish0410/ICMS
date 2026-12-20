import calendar
from datetime import datetime, timezone
import math
from typing import Optional
import uuid
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, field_validator

from app.core.sanitization import escape_postgrest_like, sanitize_text
from app.core.security import ADMIN_ROLES, STAFF_ROLES, get_current_user, get_role_name
from app.core.supabase import get_supabase

router = APIRouter(prefix="/api/attendance", tags=["Attendance"])

IST = ZoneInfo("Asia/Kolkata")


def require_admin_or_faculty(user: dict):
    role = get_role_name(user)
    if role not in STAFF_ROLES:
        raise HTTPException(status_code=403, detail="Admin or Faculty access required.")


def _validate_uuid(value: str, label: str = "ID") -> str:
    try:
        return str(uuid.UUID(str(value).strip()))
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Invalid {label} format.")


def _haversine_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    earth_radius_m = 6371e3
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = (
        math.sin(dphi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    )
    return earth_radius_m * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def get_student_id_from_user(user: dict, supabase) -> int:
    """Derives student_id from the authenticated ICMS JWT user."""
    user_id = user.get("id")
    res = supabase.table("students").select("id").eq("user_id", user_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Student profile not found for your account.")
    return res.data[0]["id"]


def to_ist(ts_str: Optional[str]) -> Optional[str]:
    if not ts_str:
        return None
    try:
        dt = datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
        return dt.astimezone(IST).strftime("%I:%M:%S %p")
    except Exception:
        return ts_str


def to_ist_datetime(ts_str: Optional[str]) -> Optional[str]:
    if not ts_str:
        return None
    try:
        dt = datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
        return dt.astimezone(IST).strftime("%d-%b-%Y %I:%M:%S %p")
    except Exception:
        return ts_str


def session_date_ist(created_at_str: str) -> str:
    dt = datetime.fromisoformat(created_at_str.replace("Z", "+00:00"))
    return dt.astimezone(IST).strftime("%Y-%m-%d")


def session_date_display(created_at_str: str) -> str:
    dt = datetime.fromisoformat(created_at_str.replace("Z", "+00:00"))
    return dt.astimezone(IST).strftime("%d-%b-%Y")


# ─── Session Info & Mark Attendance ───────────────────────────────────────────

class MarkAttendanceRequest(BaseModel):
    session_id: str
    ic_number: Optional[str] = Field(None, max_length=32)
    latitude: Optional[float] = Field(None, ge=-90.0, le=90.0)
    longitude: Optional[float] = Field(None, ge=-180.0, le=180.0)
    device_id: Optional[str] = Field(None, max_length=128)


@router.get("/session/{session_id}")
def get_session(session_id: str):
    """Public session metadata for QR scan UI (omits teacher GPS coordinates)."""
    valid_session_id = _validate_uuid(session_id, "session_id")
    supabase = get_supabase()
    res = (
        supabase.table("attendance_sessions")
        .select("id, subject_name, section, is_active, created_at, expires_at, gps_radius")
        .eq("id", valid_session_id)
        .execute()
    )
    if not res.data:
        raise HTTPException(status_code=404, detail="Session not found. Please scan a valid QR code.")

    session_data = res.data[0]
    expires_at = datetime.fromisoformat(session_data["expires_at"].replace("Z", "+00:00"))
    if datetime.now(timezone.utc) > expires_at:
        session_data["is_active"] = False

    return session_data


@router.post("/mark")
def mark_attendance(
    req: MarkAttendanceRequest,
    current_user: dict = Depends(get_current_user),
):
    """Authenticated endpoint: marks attendance strictly for the authenticated student."""
    if get_role_name(current_user) != "student":
        raise HTTPException(status_code=403, detail="Only students can mark attendance.")

    valid_session_id = _validate_uuid(req.session_id, "session_id")
    supabase = get_supabase()

    # 1. Verify session
    session_res = supabase.table("attendance_sessions").select("*").eq("id", valid_session_id).execute()
    if not session_res.data:
        raise HTTPException(status_code=404, detail="Invalid session. Please scan the QR code again.")

    session_data = session_res.data[0]
    if not session_data.get("is_active"):
        raise HTTPException(status_code=400, detail="This attendance session has been closed.")

    expires_at = datetime.fromisoformat(session_data["expires_at"].replace("Z", "+00:00"))
    if datetime.now(timezone.utc) > expires_at:
        raise HTTPException(status_code=400, detail="This attendance session has expired.")

    # 2. Enforce GPS radius when configured on the session
    gps_radius = session_data.get("gps_radius")
    sess_lat = session_data.get("gps_latitude")
    sess_lng = session_data.get("gps_longitude")
    if gps_radius is not None and sess_lat is not None and sess_lng is not None:
        if (
            req.latitude is None
            or req.longitude is None
            or not math.isfinite(req.latitude)
            or not math.isfinite(req.longitude)
        ):
            raise HTTPException(status_code=400, detail="GPS location is required for this session.")
        distance = _haversine_meters(req.latitude, req.longitude, float(sess_lat), float(sess_lng))
        if distance > float(gps_radius):
            raise HTTPException(status_code=403, detail="You are outside the allowed attendance radius.")

    # 3. Verify IC ownership against authenticated user
    user_ic = (current_user.get("ic_number") or "").strip().upper()
    if req.ic_number and req.ic_number.strip().upper() != user_ic:
        raise HTTPException(status_code=403, detail="IC Number does not match your authenticated account.")

    student_id = get_student_id_from_user(current_user, supabase)
    student_name = current_user.get("full_name", "Student")

    # 4. Check for duplicate
    dup_res = (
        supabase.table("attendance_records")
        .select("id")
        .eq("session_id", valid_session_id)
        .eq("student_id", student_id)
        .execute()
    )
    if dup_res.data:
        raise HTTPException(status_code=400, detail="Attendance already marked for this session.")

    # 5. Insert attendance record
    now_iso = datetime.now(timezone.utc).isoformat()
    supabase.table("attendance_records").insert(
        {
            "session_id": valid_session_id,
            "student_id": student_id,
            "student_name": student_name,
            "student_identifier": user_ic,
            "marked_at": now_iso,
            "latitude": req.latitude,
            "longitude": req.longitude,
            "device_id": req.device_id,
        }
    ).execute()

    return {"success": True, "message": f"Attendance marked for {student_name}!"}


# ─── Session Records (Live) ───────────────────────────────────────────────────

@router.get("/session/{session_id}/records")
def get_attendance_records(session_id: str, current_user: dict = Depends(get_current_user)):
    """Fetch all attendance records for a session (Admin/Faculty only)."""
    require_admin_or_faculty(current_user)
    valid_session_id = _validate_uuid(session_id, "session_id")
    supabase = get_supabase()

    sess_res = supabase.table("attendance_sessions").select("faculty_id").eq("id", valid_session_id).execute()
    if not sess_res.data:
        raise HTTPException(status_code=404, detail="Session not found.")
    if get_role_name(current_user) not in ADMIN_ROLES and sess_res.data[0].get("faculty_id") != current_user["id"]:
        raise HTTPException(status_code=403, detail="Access denied for this session.")

    res = (
        supabase.table("attendance_records")
        .select("*")
        .eq("session_id", valid_session_id)
        .order("marked_at", desc=True)
        .execute()
    )
    return res.data or []


# ─── Create Session ───────────────────────────────────────────────────────────

class CreateSessionRequest(BaseModel):
    subject_name: str = Field(..., min_length=1, max_length=120)
    section: str = Field(..., min_length=1, max_length=60)
    duration_minutes: int = Field(..., ge=1, le=720)
    gps_latitude: Optional[float] = Field(None, ge=-90.0, le=90.0)
    gps_longitude: Optional[float] = Field(None, ge=-180.0, le=180.0)
    gps_radius: Optional[int] = Field(None, ge=10, le=10000)

    @field_validator("subject_name", "section")
    @classmethod
    def check_text(cls, v: str) -> str:
        res = sanitize_text(v, max_length=120, allow_newlines=False)
        if not res:
            raise ValueError("Field cannot be empty")
        return res


@router.post("/session/create")
def create_session(req: CreateSessionRequest, current_user: dict = Depends(get_current_user)):
    """Create a new attendance session (Admin/Faculty only)."""
    require_admin_or_faculty(current_user)
    supabase = get_supabase()

    now_ts = datetime.now(timezone.utc).timestamp()
    expires_at = datetime.fromtimestamp(now_ts + (req.duration_minutes * 60), timezone.utc).isoformat()

    data = {
        "faculty_id": current_user["id"],
        "subject_name": req.subject_name,
        "section": req.section,
        "is_active": True,
        "expires_at": expires_at,
        "gps_latitude": req.gps_latitude,
        "gps_longitude": req.gps_longitude,
        "gps_radius": req.gps_radius,
    }

    res = supabase.table("attendance_sessions").insert(data).execute()
    if not res.data:
        raise HTTPException(status_code=400, detail="Failed to create session. Please try again.")

    return {"success": True, "session": res.data[0]}


# ─── Close Session ────────────────────────────────────────────────────────────

@router.post("/session/{session_id}/close")
def close_session(session_id: str, current_user: dict = Depends(get_current_user)):
    """Close an active attendance session (Admin/Session Owner only)."""
    require_admin_or_faculty(current_user)
    valid_session_id = _validate_uuid(session_id, "session_id")
    supabase = get_supabase()

    sess_res = supabase.table("attendance_sessions").select("faculty_id").eq("id", valid_session_id).execute()
    if not sess_res.data:
        raise HTTPException(status_code=404, detail="Session not found.")
    if get_role_name(current_user) not in ADMIN_ROLES and sess_res.data[0].get("faculty_id") != current_user["id"]:
        raise HTTPException(status_code=403, detail="Only admins or the session creator may close this session.")

    supabase.table("attendance_sessions").update({"is_active": False}).eq("id", valid_session_id).execute()
    return {"success": True}


# ─── REPORTING: Session List ──────────────────────────────────────────────────

@router.get("/report/sessions")
def list_sessions(
    date: Optional[str] = Query(None, max_length=16, description="Filter by date YYYY-MM-DD (IST)"),
    section: Optional[str] = Query(None, max_length=60),
    subject: Optional[str] = Query(None, max_length=120),
    current_user: dict = Depends(get_current_user),
):
    require_admin_or_faculty(current_user)
    supabase = get_supabase()

    query = supabase.table("attendance_sessions").select(
        "id, subject_name, section, faculty_id, is_active, created_at, expires_at, gps_radius"
    )

    if section:
        query = query.eq("section", section)
    if subject:
        safe_subject = escape_postgrest_like(subject)
        if safe_subject:
            query = query.ilike("subject_name", f"%{safe_subject}%")

    query = query.order("created_at", desc=True)
    res = query.execute()
    sessions = res.data or []

    if date:
        sessions = [s for s in sessions if session_date_ist(s["created_at"]) == date]

    result = []
    for s in sessions:
        count_res = (
            supabase.table("attendance_records")
            .select("id", count="exact")
            .eq("session_id", s["id"])
            .execute()
        )
        s["record_count"] = count_res.count or 0
        s["session_date"] = session_date_display(s["created_at"])
        s["session_date_iso"] = session_date_ist(s["created_at"])
        result.append(s)

    return result


# ─── REPORTING: Daily Report ──────────────────────────────────────────────────

@router.get("/report/daily")
def daily_attendance_report(
    date: str = Query(..., max_length=16, description="Date in YYYY-MM-DD (IST)"),
    section: Optional[str] = Query(None, max_length=60),
    subject: Optional[str] = Query(None, max_length=120),
    current_user: dict = Depends(get_current_user),
):
    require_admin_or_faculty(current_user)
    supabase = get_supabase()

    session_query = supabase.table("attendance_sessions").select(
        "id, subject_name, section, faculty_id, created_at, expires_at"
    )
    if section:
        session_query = session_query.eq("section", section)
    if subject:
        safe_subject = escape_postgrest_like(subject)
        if safe_subject:
            session_query = session_query.ilike("subject_name", f"%{safe_subject}%")

    session_res = session_query.execute()
    all_sessions = session_res.data or []
    day_sessions = [s for s in all_sessions if session_date_ist(s["created_at"]) == date]

    if not day_sessions:
        return {"date": date, "sessions": [], "rows": [], "total_present": 0, "total_absent": 0}

    rows = []
    total_present = 0
    total_absent = 0

    for sess in day_sessions:
        sess_id = sess["id"]
        sess_section = sess.get("section") or ""
        sess_subject = sess.get("subject_name", "")

        if not sess_section.strip():
            rec_res = (
                supabase.table("attendance_records")
                .select("student_id, student_name, student_identifier, marked_at")
                .eq("session_id", sess_id)
                .execute()
            )
            for rec in (rec_res.data or []):
                total_present += 1
                rows.append(
                    {
                        "session_id": sess_id,
                        "subject_name": sess_subject,
                        "section": sess_section or "Not specified",
                        "date": date,
                        "date_display": session_date_display(sess["created_at"]),
                        "student_id": rec["student_id"],
                        "student_name": rec["student_name"],
                        "ic_number": rec["student_identifier"],
                        "status": "PRESENT",
                        "marked_at": rec["marked_at"],
                        "present_time": to_ist(rec["marked_at"]),
                        "present_time_full": to_ist_datetime(rec["marked_at"]),
                    }
                )
            continue

        students_res = (
            supabase.table("students")
            .select("id, user_id, section, users!inner(id, full_name, ic_number)")
            .eq("section", sess_section)
            .execute()
        )
        expected_students = students_res.data or []

        rec_res = (
            supabase.table("attendance_records")
            .select("student_id, marked_at")
            .eq("session_id", sess_id)
            .execute()
        )
        present_map = {r["student_id"]: r["marked_at"] for r in (rec_res.data or [])}

        for stu in expected_students:
            user_info = stu.get("users") or {}
            if isinstance(user_info, list):
                user_info = user_info[0] if user_info else {}
            stu_id = stu["id"]
            if stu_id in present_map:
                status = "PRESENT"
                marked_at = present_map[stu_id]
                present_time = to_ist(marked_at)
                present_time_full = to_ist_datetime(marked_at)
                total_present += 1
            else:
                status = "ABSENT"
                marked_at = None
                present_time = None
                present_time_full = None
                total_absent += 1

            rows.append(
                {
                    "session_id": sess_id,
                    "subject_name": sess_subject,
                    "section": sess_section,
                    "date": date,
                    "date_display": session_date_display(sess["created_at"]),
                    "student_id": stu_id,
                    "student_name": user_info.get("full_name", "Unknown"),
                    "ic_number": user_info.get("ic_number", ""),
                    "status": status,
                    "marked_at": marked_at,
                    "present_time": present_time,
                    "present_time_full": present_time_full,
                }
            )

    rows.sort(key=lambda r: (r["status"] != "PRESENT", r.get("student_name", "")))

    return {
        "date": date,
        "sessions": [
            {
                "id": s["id"],
                "subject_name": s.get("subject_name"),
                "section": s.get("section"),
                "session_date": session_date_display(s["created_at"]),
            }
            for s in day_sessions
        ],
        "rows": rows,
        "total_present": total_present,
        "total_absent": total_absent,
    }


# ─── REPORTING: Monthly Report ────────────────────────────────────────────────

@router.get("/report/monthly")
def monthly_attendance_report(
    month: int = Query(..., ge=1, le=12),
    year: int = Query(..., ge=2020, le=2100),
    section: Optional[str] = Query(None, max_length=60),
    subject: Optional[str] = Query(None, max_length=120),
    current_user: dict = Depends(get_current_user),
):
    require_admin_or_faculty(current_user)
    supabase = get_supabase()

    days_in_month = calendar.monthrange(year, month)[1]
    start_utc = f"{year:04d}-{month:02d}-01T00:00:00+05:30"
    end_utc = f"{year:04d}-{month:02d}-{days_in_month:02d}T23:59:59+05:30"

    session_query = (
        supabase.table("attendance_sessions")
        .select("id, subject_name, section, faculty_id, created_at, expires_at")
        .gte("created_at", start_utc)
        .lte("created_at", end_utc)
    )
    if section:
        session_query = session_query.eq("section", section)
    if subject:
        safe_subject = escape_postgrest_like(subject)
        if safe_subject:
            session_query = session_query.ilike("subject_name", f"%{safe_subject}%")

    session_res = session_query.execute()
    all_sessions = session_res.data or []

    sessions_by_date: dict[str, list] = {}
    for s in all_sessions:
        d = session_date_ist(s["created_at"])
        sessions_by_date.setdefault(d, []).append(s)

    active_dates = sorted(sessions_by_date.keys())
    section_students: dict[str, list] = {}
    sections_needed = {s.get("section") for s in all_sessions if s.get("section")}
    for sec in sections_needed:
        stu_res = (
            supabase.table("students")
            .select("id, user_id, section, users!inner(id, full_name, ic_number)")
            .eq("section", sec)
            .execute()
        )
        section_students[sec] = stu_res.data or []

    session_ids = [s["id"] for s in all_sessions]
    presence_map: dict = {}
    if session_ids:
        rec_res = (
            supabase.table("attendance_records")
            .select("session_id, student_id, marked_at")
            .in_("session_id", session_ids)
            .execute()
        )
        for r in (rec_res.data or []):
            presence_map[(r["session_id"], r["student_id"])] = r["marked_at"]

    student_index: dict[int, dict] = {}
    for students in section_students.values():
        for stu in students:
            if stu["id"] not in student_index:
                user_info = stu.get("users") or {}
                if isinstance(user_info, list):
                    user_info = user_info[0] if user_info else {}
                student_index[stu["id"]] = {
                    "student_id": stu["id"],
                    "student_name": user_info.get("full_name", "Unknown"),
                    "ic_number": user_info.get("ic_number", ""),
                    "section": stu.get("section", ""),
                }

    rows = []
    for stu_id, stu_info in student_index.items():
        stu_section = stu_info["section"]
        day_cells: dict[str, dict] = {}
        present_count = 0
        absent_count = 0
        applicable_sessions = 0

        for d in active_dates:
            day_sessions = sessions_by_date[d]
            applicable = [s for s in day_sessions if s.get("section") == stu_section]
            if not applicable:
                day_cells[d] = {"status": "NO_SESSION", "sessions": []}
                continue

            session_cells = []
            for sess in applicable:
                applicable_sessions += 1
                if (sess["id"], stu_id) in presence_map:
                    present_count += 1
                    session_cells.append(
                        {
                            "session_id": sess["id"],
                            "subject": sess.get("subject_name", ""),
                            "status": "PRESENT",
                            "marked_at": presence_map[(sess["id"], stu_id)],
                            "present_time": to_ist(presence_map[(sess["id"], stu_id)]),
                        }
                    )
                else:
                    absent_count += 1
                    session_cells.append(
                        {
                            "session_id": sess["id"],
                            "subject": sess.get("subject_name", ""),
                            "status": "ABSENT",
                            "marked_at": None,
                            "present_time": None,
                        }
                    )

            if all(c["status"] == "PRESENT" for c in session_cells):
                day_status = "PRESENT"
            elif any(c["status"] == "PRESENT" for c in session_cells):
                day_status = "PARTIAL"
            else:
                day_status = "ABSENT"

            primary_time = next(
                (c["present_time"] for c in session_cells if c["status"] == "PRESENT"), None
            )
            day_cells[d] = {
                "status": day_status,
                "sessions": session_cells,
                "present_time": primary_time,
            }

        percentage = round(present_count / applicable_sessions * 100, 2) if applicable_sessions > 0 else 0.0
        rows.append(
            {
                **stu_info,
                "days": day_cells,
                "present": present_count,
                "absent": absent_count,
                "applicable_sessions": applicable_sessions,
                "percentage": percentage,
            }
        )

    rows.sort(key=lambda r: r.get("student_name", ""))

    return {
        "month": month,
        "year": year,
        "section": section,
        "subject": subject,
        "active_dates": active_dates,
        "sessions_by_date": {
            d: [
                {"id": s["id"], "subject_name": s.get("subject_name"), "section": s.get("section")}
                for s in sessions_by_date[d]
            ]
            for d in active_dates
        },
        "rows": rows,
        "summary": {
            "total_students": len(rows),
            "total_sessions": len(session_ids),
            "total_present": sum(r["present"] for r in rows),
            "total_absent": sum(r["absent"] for r in rows),
            "avg_percentage": round(sum(r["percentage"] for r in rows) / len(rows), 2) if rows else 0.0,
        },
    }


# ─── REPORTING: Subject Summary ───────────────────────────────────────────────

@router.get("/report/subject-summary")
def subject_attendance_summary(
    month: int = Query(..., ge=1, le=12),
    year: int = Query(..., ge=2020, le=2100),
    section: Optional[str] = Query(None, max_length=60),
    current_user: dict = Depends(get_current_user),
):
    require_admin_or_faculty(current_user)
    supabase = get_supabase()

    days_in_month = calendar.monthrange(year, month)[1]
    start_utc = f"{year:04d}-{month:02d}-01T00:00:00+05:30"
    end_utc = f"{year:04d}-{month:02d}-{days_in_month:02d}T23:59:59+05:30"

    session_query = (
        supabase.table("attendance_sessions")
        .select("id, subject_name, section")
        .gte("created_at", start_utc)
        .lte("created_at", end_utc)
    )
    if section:
        session_query = session_query.eq("section", section)

    session_res = session_query.execute()
    sessions = session_res.data or []

    subject_map: dict[str, dict] = {}
    for sess in sessions:
        subj = sess.get("subject_name", "Unknown")
        sec = sess.get("section", "")
        if subj not in subject_map:
            subject_map[subj] = {"sessions": [], "sections": set()}
        subject_map[subj]["sessions"].append(sess["id"])
        if sec:
            subject_map[subj]["sections"].add(sec)

    result = []
    for subj, info in subject_map.items():
        sess_ids = info["sessions"]
        sections_for_subj = info["sections"]

        total_expected = 0
        for sec in sections_for_subj:
            stu_res = supabase.table("students").select("id", count="exact").eq("section", sec).execute()
            total_expected += stu_res.count or 0

        applicable_slots = total_expected * len(sess_ids)
        if sess_ids:
            rec_res = (
                supabase.table("attendance_records")
                .select("id", count="exact")
                .in_("session_id", sess_ids)
                .execute()
            )
            present_count = rec_res.count or 0
        else:
            present_count = 0

        absent_count = max(0, applicable_slots - present_count)
        percentage = round(present_count / applicable_slots * 100, 2) if applicable_slots > 0 else 0.0

        result.append(
            {
                "subject": subj,
                "sessions": len(sess_ids),
                "present": present_count,
                "absent": absent_count,
                "applicable_slots": applicable_slots,
                "percentage": percentage,
            }
        )

    result.sort(key=lambda r: r["subject"])
    return result


# ─── REPORTING: Student Own Attendance ───────────────────────────────────────

@router.get("/report/my")
def my_attendance(
    month: int = Query(..., ge=1, le=12),
    year: int = Query(..., ge=2020, le=2100),
    date: Optional[str] = Query(None, max_length=16, description="Optional specific date YYYY-MM-DD (IST)"),
    current_user: dict = Depends(get_current_user),
):
    supabase = get_supabase()
    student_id = get_student_id_from_user(current_user, supabase)

    stu_res = (
        supabase.table("students")
        .select("id, section, users!inner(id, full_name, ic_number)")
        .eq("id", student_id)
        .execute()
    )
    if not stu_res.data:
        raise HTTPException(status_code=404, detail="Student not found.")

    stu = stu_res.data[0]
    stu_section = stu.get("section") or ""
    user_info = stu.get("users") or {}
    if isinstance(user_info, list):
        user_info = user_info[0] if user_info else {}

    days_in_month = calendar.monthrange(year, month)[1]
    start_utc = f"{year:04d}-{month:02d}-01T00:00:00+05:30"
    end_utc = f"{year:04d}-{month:02d}-{days_in_month:02d}T23:59:59+05:30"

    session_query = (
        supabase.table("attendance_sessions")
        .select("id, subject_name, section, created_at, expires_at")
        .gte("created_at", start_utc)
        .lte("created_at", end_utc)
    )
    if stu_section:
        session_query = session_query.eq("section", stu_section)

    session_res = session_query.execute()
    all_sessions = session_res.data or []
    if date:
        all_sessions = [s for s in all_sessions if session_date_ist(s["created_at"]) == date]

    if not all_sessions:
        return {
            "student_name": user_info.get("full_name", ""),
            "ic_number": user_info.get("ic_number", ""),
            "section": stu_section,
            "month": month,
            "year": year,
            "rows": [],
            "summary": {"present": 0, "absent": 0, "applicable_sessions": 0, "percentage": 0.0},
        }

    session_ids = [s["id"] for s in all_sessions]
    rec_res = (
        supabase.table("attendance_records")
        .select("session_id, marked_at")
        .in_("session_id", session_ids)
        .eq("student_id", student_id)
        .execute()
    )
    presence_map = {r["session_id"]: r["marked_at"] for r in (rec_res.data or [])}

    rows = []
    present_count = 0
    absent_count = 0

    for sess in sorted(all_sessions, key=lambda s: s["created_at"]):
        sess_id = sess["id"]
        if sess_id in presence_map:
            status = "PRESENT"
            marked_at = presence_map[sess_id]
            present_time = to_ist(marked_at)
            present_count += 1
        else:
            status = "ABSENT"
            marked_at = None
            present_time = None
            absent_count += 1

        rows.append(
            {
                "session_id": sess_id,
                "date": session_date_ist(sess["created_at"]),
                "date_display": session_date_display(sess["created_at"]),
                "subject_name": sess.get("subject_name", ""),
                "section": stu_section,
                "status": status,
                "marked_at": marked_at,
                "present_time": present_time,
                "present_time_full": to_ist_datetime(marked_at),
            }
        )

    applicable_sessions = len(all_sessions)
    percentage = round(present_count / applicable_sessions * 100, 2) if applicable_sessions > 0 else 0.0

    return {
        "student_name": user_info.get("full_name", ""),
        "ic_number": user_info.get("ic_number", ""),
        "section": stu_section,
        "month": month,
        "year": year,
        "rows": rows,
        "summary": {
            "present": present_count,
            "absent": absent_count,
            "applicable_sessions": applicable_sessions,
            "percentage": percentage,
        },
    }


@router.get("/report/my/subjects")
def my_subject_summary(
    month: int = Query(..., ge=1, le=12),
    year: int = Query(..., ge=2020, le=2100),
    current_user: dict = Depends(get_current_user),
):
    supabase = get_supabase()
    student_id = get_student_id_from_user(current_user, supabase)

    stu_res = supabase.table("students").select("id, section").eq("id", student_id).execute()
    if not stu_res.data:
        raise HTTPException(status_code=404, detail="Student not found.")

    stu_section = stu_res.data[0].get("section") or ""
    days_in_month = calendar.monthrange(year, month)[1]
    start_utc = f"{year:04d}-{month:02d}-01T00:00:00+05:30"
    end_utc = f"{year:04d}-{month:02d}-{days_in_month:02d}T23:59:59+05:30"

    session_query = (
        supabase.table("attendance_sessions")
        .select("id, subject_name, section, created_at")
        .gte("created_at", start_utc)
        .lte("created_at", end_utc)
    )
    if stu_section:
        session_query = session_query.eq("section", stu_section)

    session_res = session_query.execute()
    all_sessions = session_res.data or []
    if not all_sessions:
        return []

    session_ids = [s["id"] for s in all_sessions]
    rec_res = (
        supabase.table("attendance_records")
        .select("session_id")
        .in_("session_id", session_ids)
        .eq("student_id", student_id)
        .execute()
    )
    present_sessions = {r["session_id"] for r in (rec_res.data or [])}

    subject_map: dict[str, dict] = {}
    for sess in all_sessions:
        subj = sess.get("subject_name", "Unknown")
        if subj not in subject_map:
            subject_map[subj] = {"total": 0, "present": 0}
        subject_map[subj]["total"] += 1
        if sess["id"] in present_sessions:
            subject_map[subj]["present"] += 1

    result = []
    for subj, info in subject_map.items():
        total = info["total"]
        present = info["present"]
        absent = total - present
        percentage = round(present / total * 100, 2) if total > 0 else 0.0
        result.append(
            {
                "subject": subj,
                "total": total,
                "present": present,
                "absent": absent,
                "percentage": percentage,
            }
        )

    result.sort(key=lambda r: r["subject"])
    return result
