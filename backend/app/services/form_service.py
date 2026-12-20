from datetime import datetime, timezone
import logging
import json
from typing import Any, Dict

from app.core.exceptions import (
    BusinessLogicError,
    NotFoundError,
    PermissionDeniedError,
    ValidationError,
)
from app.core.security import (
    ADMIN_ROLES,
    SAFE_STUDENT_SELECT,
    SAFE_USER_SELECT,
    get_role_name,
    strip_sensitive_fields,
)
from app.core.supabase import get_supabase
from app.schemas import FormCreate, FormResponseCreate, FormUpdate

logger = logging.getLogger("icms.forms")


def _parse_iso(ts: str) -> datetime:
    dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def _is_form_currently_open(form: dict) -> bool:
    if form.get("status") != "Published":
        return False
    now = datetime.now(timezone.utc)
    if form.get("publish_date") and now < _parse_iso(form["publish_date"]):
        return False
    if form.get("close_date") and now > _parse_iso(form["close_date"]):
        return False
    return True


def list_forms(page: int, size: int, current_user: dict) -> Dict[str, Any]:
    supabase = get_supabase()
    query = supabase.table("forms").select("*, form_questions(id)", count="exact")

    role_name = get_role_name(current_user)
    is_admin = role_name in ADMIN_ROLES

    if not is_admin:
        query = query.eq("status", "Published")

    res = query.order("created_at", desc=True).execute()
    forms = res.data or []
    total = res.count or 0

    if not is_admin:
        forms = [f for f in forms if _is_form_currently_open(f)]
        total = len(forms)

    start = (page - 1) * size
    forms = forms[start : start + size]

    for form in forms:
        form["question_count"] = len(form.pop("form_questions", []) or [])
    if not is_admin and forms:
        student = current_user.get("student") or {}
        if isinstance(student, list):
            student = student[0]
        if student.get("id"):
            submitted = supabase.table("form_responses").select("form_id").eq(
                "student_id", student["id"]
            ).in_("form_id", [row["id"] for row in forms]).execute()
            done = {row["form_id"] for row in submitted.data}
            for row in forms:
                row["submitted"] = row["id"] in done

    if is_admin:
        for f in forms:
            sub_res = supabase.table("form_responses").select("id", count="exact").eq("form_id", f["id"]).execute()
            f["response_count"] = sub_res.count or 0

    return {
        "items": forms,
        "total": total,
        "page": page,
        "size": size,
    }


def get_form(form_id: int, current_user: dict) -> Dict[str, Any]:
    supabase = get_supabase()
    res = (
        supabase.table("forms")
        .select("*, questions:form_questions(*, options:question_options(*))")
        .eq("id", form_id)
        .execute()
    )

    if not res.data:
        raise NotFoundError("Form not found")

    form = res.data[0]
    role_name = get_role_name(current_user)
    is_admin = role_name in ADMIN_ROLES

    if not is_admin and not _is_form_currently_open(form):
        raise PermissionDeniedError("This form is not currently available")

    form["questions"] = sorted(form.get("questions", []), key=lambda x: x.get("order_no", 0))
    for q in form["questions"]:
        q["options"] = sorted(q.get("options", []), key=lambda x: x.get("order_no", 0))

    if is_admin:
        sub_res = supabase.table("form_responses").select("id", count="exact").eq("form_id", form["id"]).execute()
        form["response_count"] = sub_res.count or 0

    return form


def create_form(req: FormCreate, current_user: dict) -> Dict[str, Any]:
    supabase = get_supabase()

    new_form = {
        "title": req.title,
        "description": req.description,
        "category": req.category,
        "status": req.status,
        "settings": req.settings,
        "publish_date": req.publish_date.isoformat() if req.publish_date else None,
        "close_date": req.close_date.isoformat() if req.close_date else None,
        "created_by": current_user["id"],
    }

    try:
        res = supabase.table("forms").insert(new_form).execute()
        if not res.data:
            raise BusinessLogicError("Failed to create form.", status_code=500)
        form_id = res.data[0]["id"]
    except BusinessLogicError:
        raise
    except Exception as e:
        logger.error("Error creating form: %s", type(e).__name__)
        raise ValidationError("Invalid form configuration or database constraint error")

    for q_idx, q in enumerate(req.questions):
        new_q = {
            "form_id": form_id,
            "question": q.question,
            "type": q.type,
            "required": q.required,
            "order_no": q.order_no or q_idx,
            "validation": q.validation,
            "logic": q.logic,
        }
        q_res = supabase.table("form_questions").insert(new_q).execute()
        q_id = q_res.data[0]["id"]

        if q.options:
            opts_to_insert = [
                {
                    "question_id": q_id,
                    "option_text": opt.option_text,
                    "order_no": opt.order_no or o_idx,
                }
                for o_idx, opt in enumerate(q.options)
            ]
            supabase.table("question_options").insert(opts_to_insert).execute()

    final = (
        supabase.table("forms")
        .select("*, questions:form_questions(*, options:question_options(*))")
        .eq("id", form_id)
        .execute()
    )
    return final.data[0]


def update_form(form_id: int, req: FormUpdate, current_user: dict) -> Dict[str, Any]:
    supabase = get_supabase()
    existing = supabase.table("forms").select("id").eq("id", form_id).execute()
    if not existing.data:
        raise NotFoundError("Form not found")

    if req.questions is not None:
        recorded = supabase.table("form_responses").select("id").eq("form_id", form_id).limit(1).execute()
        if recorded.data:
            raise ValidationError("Questions cannot change after responses have been received.")
    data = req.model_dump(exclude_unset=True)
    update_payload = {}
    for key in ["title", "description", "category", "status", "settings"]:
        if key in data:
            update_payload[key] = data[key]

    if "publish_date" in data:
        update_payload["publish_date"] = data["publish_date"].isoformat() if data["publish_date"] else None
    if "close_date" in data:
        update_payload["close_date"] = data["close_date"].isoformat() if data["close_date"] else None

    if update_payload:
        supabase.table("forms").update(update_payload).eq("id", form_id).execute()

    if req.questions is not None:
        supabase.table("form_questions").delete().eq("form_id", form_id).execute()

        for q_idx, q in enumerate(req.questions):
            new_q = {
                "form_id": form_id,
                "question": q.question,
                "type": q.type,
                "required": q.required,
                "order_no": q.order_no or q_idx,
                "validation": q.validation,
                "logic": q.logic,
            }
            q_res = supabase.table("form_questions").insert(new_q).execute()
            q_id = q_res.data[0]["id"]
            if q.options:
                opts = [
                    {
                        "question_id": q_id,
                        "option_text": opt.option_text,
                        "order_no": opt.order_no or o_idx,
                    }
                    for o_idx, opt in enumerate(q.options)
                ]
                supabase.table("question_options").insert(opts).execute()

    final = (
        supabase.table("forms")
        .select("*, questions:form_questions(*, options:question_options(*))")
        .eq("id", form_id)
        .execute()
    )
    return final.data[0]


def delete_form(form_id: int, current_user: dict) -> None:
    supabase = get_supabase()
    supabase.table("forms").delete().eq("id", form_id).execute()


def submit_form(form_id: int, req: FormResponseCreate, current_user: dict) -> Dict[str, Any]:
    student_data = current_user.get("student")
    if not student_data:
        raise PermissionDeniedError("Only students can submit forms.")
    student_id = student_data[0]["id"] if isinstance(student_data, list) else student_data["id"]

    supabase = get_supabase()
    form_res = (
        supabase.table("forms")
        .select("settings, status, publish_date, close_date, questions:form_questions(id, required, type, options:question_options(option_text))")
        .eq("id", form_id)
        .execute()
    )
    if not form_res.data or not _is_form_currently_open(form_res.data[0]):
        raise NotFoundError("Form not active")

    form_row = form_res.data[0]
    form_settings = form_row.get("settings") or {}
    if form_settings.get("one_response_per_student", True):
        existing = (
            supabase.table("form_responses")
            .select("id")
            .eq("form_id", form_id)
            .eq("student_id", student_id)
            .execute()
        )
        if existing.data:
            raise ValidationError("You have already submitted this form.")

    questions = form_row.get("questions") or []
    valid_q_ids = {q["id"] for q in questions}
    required_q_ids = {q["id"] for q in questions if q.get("required")}

    provided_by_q = {}
    for a in req.answers:
        if a.question_id not in valid_q_ids:
            raise ValidationError(f"Question {a.question_id} does not belong to this form")
        if a.question_id in provided_by_q:
            raise ValidationError("Submit one answer per question.")
        provided_by_q[a.question_id] = a

    for question in questions:
        item = provided_by_q.get(question["id"])
        if not item:
            continue
        kind = question["type"]
        if kind == "File Upload":
            if question["required"] and not item.file_path:
                raise ValidationError("Attach a file for each required upload.")
            continue
        if item.file_path:
            raise ValidationError("This question does not accept attachments.")
        if not item.answer or kind not in ("Checkboxes", "Multiple Choice", "Dropdown"):
            continue
        allowed = {o["option_text"] for o in question["options"]}
        try:
            values = json.loads(item.answer) if kind == "Checkboxes" else [item.answer]
        except ValueError:
            raise ValidationError("Invalid selection.")
        if (not isinstance(values, list) or not values
                or any(not isinstance(v, str) or v not in allowed for v in values)
                or len(set(values)) != len(values)):
            raise ValidationError("Choose from the available options.")

    for rq_id in required_q_ids:
        ans = provided_by_q.get(rq_id)
        if not ans or (not (ans.answer or "").strip() and not (ans.file_path or "").strip()):
            raise ValidationError("Please complete all required questions")

    res = (
        supabase.table("form_responses")
        .insert({"form_id": form_id, "student_id": student_id, "status": "Completed"})
        .execute()
    )
    response_id = res.data[0]["id"]

    answers_to_insert = [
        {
            "response_id": response_id,
            "question_id": a.question_id,
            "answer": a.answer,
            "file_path": a.file_path,
        }
        for a in req.answers
    ]
    if answers_to_insert:
        supabase.table("response_answers").insert(answers_to_insert).execute()

    final = (
        supabase.table("form_responses")
        .select(
            f"*, student:students({SAFE_STUDENT_SELECT}, user:users({SAFE_USER_SELECT})), answers:response_answers(*)"
        )
        .eq("id", response_id)
        .execute()
    )
    return strip_sensitive_fields(final.data[0])


def list_responses(form_id: int, page: int, size: int, current_user: dict) -> Dict[str, Any]:
    supabase = get_supabase()
    query = (
        supabase.table("form_responses")
        .select(
            f"*, student:students({SAFE_STUDENT_SELECT}, user:users({SAFE_USER_SELECT})), answers:response_answers(*)",
            count="exact",
        )
        .eq("form_id", form_id)
    )
    res = query.order("submitted_at", desc=True).range((page - 1) * size, page * size - 1).execute()

    return {
        "items": strip_sensitive_fields(res.data or []),
        "total": res.count or 0,
        "page": page,
        "size": size,
    }
