from datetime import datetime
import io
import logging
import pandas as pd
from fastapi.responses import StreamingResponse

from app.core.exceptions import BusinessLogicError
from app.core.sanitization import escape_csv_cell
from app.core.security import SAFE_USER_SELECT
from app.core.supabase import get_supabase

logger = logging.getLogger("icms.exports")


def export_students(current_user: dict) -> StreamingResponse:
    try:
        supabase = get_supabase()
        res = (
            supabase.table("students")
            .select(f"id, department, year, user:users({SAFE_USER_SELECT})")
            .execute()
        )

        data = []
        for s in (res.data or []):
            user = s.get("user") or {}
            data.append(
                {
                    "ID": s.get("id"),
                    "Name": escape_csv_cell(user.get("full_name", "")),
                    "IC Number": escape_csv_cell(user.get("ic_number", "")),
                    "Email": escape_csv_cell(user.get("email", "")),
                    "Mobile": escape_csv_cell(user.get("mobile", "")),
                    "Department": escape_csv_cell(s.get("department", "")),
                    "Year": s.get("year", ""),
                    "Active Status": "Active" if user.get("is_active") else "Inactive",
                    "Registration Date": user.get("created_at", "")[:10] if user.get("created_at") else "",
                }
            )

        df = pd.DataFrame(data)
        output = io.BytesIO()
        with pd.ExcelWriter(output, engine="openpyxl") as writer:
            df.to_excel(writer, index=False, sheet_name="Students")
        output.seek(0)

        filename = f"Students_Export_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx"
        headers = {"Content-Disposition": f'attachment; filename="{filename}"'}
        return StreamingResponse(
            output,
            headers=headers,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
    except Exception as e:
        logger.error("Failed to export students: %s", type(e).__name__)
        raise BusinessLogicError("Failed to generate export file.", status_code=500)


def export_attendance(event_id: int, current_user: dict) -> StreamingResponse:
    try:
        supabase = get_supabase()
        query = supabase.table("attendance").select(
            f"id, timestamp, method, status, notes, student:students(user:users({SAFE_USER_SELECT})), event:events(title)"
        )
        if event_id:
            query = query.eq("event_id", event_id)

        res = query.execute()

        data = []
        for a in (res.data or []):
            student = a.get("student") or {}
            user = student.get("user") or {}
            event = a.get("event") or {}
            data.append(
                {
                    "Attendance ID": a.get("id"),
                    "Date & Time": a.get("timestamp", ""),
                    "Student Name": escape_csv_cell(user.get("full_name", "")),
                    "IC Number": escape_csv_cell(user.get("ic_number", "")),
                    "Event": escape_csv_cell(event.get("title", "")),
                    "Method": escape_csv_cell(a.get("method", "")),
                    "Status": escape_csv_cell(a.get("status", "")),
                    "Notes": escape_csv_cell(a.get("notes", "")),
                }
            )

        df = pd.DataFrame(data)
        output = io.BytesIO()
        with pd.ExcelWriter(output, engine="openpyxl") as writer:
            df.to_excel(writer, index=False, sheet_name="Attendance")
        output.seek(0)

        filename = f"Attendance_Export_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx"
        headers = {"Content-Disposition": f'attachment; filename="{filename}"'}
        return StreamingResponse(
            output,
            headers=headers,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
    except Exception as e:
        logger.error("Failed to export attendance: %s", type(e).__name__)
        raise BusinessLogicError("Failed to generate export file.", status_code=500)


def export_form_responses(form_id: int, format: str, current_user: dict) -> StreamingResponse:
    try:
        supabase = get_supabase()

        form_res = (
            supabase.table("forms").select("*, questions:form_questions(*)").eq("id", form_id).execute()
        )
        if not form_res.data:
            raise BusinessLogicError("Form not found", status_code=404)

        questions = form_res.data[0].get("questions", [])
        questions.sort(key=lambda q: q.get("order_no", 0))

        query = (
            supabase.table("form_responses")
            .select(
                f"id, submitted_at, status, student:students(id, user:users({SAFE_USER_SELECT})), answers:response_answers(*)"
            )
            .eq("form_id", form_id)
            .order("submitted_at", desc=True)
        )
        res = query.execute()

        data = []
        for r in (res.data or []):
            student = r.get("student") or {}
            user = student.get("user") or {}
            answers = {
                a.get("question_id"): (a.get("answer") or a.get("file_path") or "")
                for a in (r.get("answers") or [])
            }

            row = {
                "Response ID": r.get("id"),
                "Student Name": escape_csv_cell(user.get("full_name", "Anonymous")),
                "IC Number": escape_csv_cell(user.get("ic_number", "-")),
                "Submitted On": (
                    r.get("submitted_at", "")[:19].replace("T", " ") if r.get("submitted_at") else ""
                ),
                "Status": escape_csv_cell(r.get("status", "")),
            }

            for q in questions:
                q_col = str(escape_csv_cell(q.get("question") or f"Question_{q.get('id')}"))
                row[q_col] = escape_csv_cell(answers.get(q.get("id"), ""))

            data.append(row)

        df = pd.DataFrame(data)
        output = io.BytesIO()

        if format.lower() == "excel":
            with pd.ExcelWriter(output, engine="openpyxl") as writer:
                df.to_excel(writer, index=False, sheet_name="Responses")
            media_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            ext = "xlsx"
        else:
            df.to_csv(output, index=False)
            media_type = "text/csv"
            ext = "csv"

        output.seek(0)
        filename = f"Form_{form_id}_Responses_{datetime.now().strftime('%Y%m%d_%H%M%S')}.{ext}"
        headers = {"Content-Disposition": f'attachment; filename="{filename}"'}
        return StreamingResponse(output, headers=headers, media_type=media_type)
    except BusinessLogicError:
        raise
    except Exception as e:
        logger.error("Failed to export form responses: %s", type(e).__name__)
        raise BusinessLogicError("Failed to generate export file.", status_code=500)
