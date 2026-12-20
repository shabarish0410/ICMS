from datetime import date, datetime
import re
from typing import Any, List, Literal, Optional
from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator

from app.core.sanitization import sanitize_optional_text, sanitize_text, validate_safe_url


# ─── Validators ───────────────────────────────────────────────────────────────

def validate_ic_number(v: str) -> str:
    cleaned = str(v).strip()
    if cleaned.endswith(".0"):
        cleaned = cleaned[:-2]
    cleaned = cleaned.upper()
    if not re.match(r"^IC\d{7}$", cleaned):
        raise ValueError("IC Number must be in format IC followed by 7 digits (e.g., IC2024001)")
    return cleaned


def validate_mobile(v: Optional[str]) -> Optional[str]:
    if v is None:
        return None
    cleaned = str(v).strip()
    if not cleaned:
        return None
    if not re.match(r"^\d{10}$", cleaned):
        raise ValueError("Mobile number must be exactly 10 digits")
    return cleaned


def validate_name(v: str) -> str:
    cleaned = sanitize_text(v, max_length=255, allow_newlines=False) or ""
    if len(cleaned) < 2:
        raise ValueError("Name must be at least 2 characters")
    if not re.match(r"^[a-zA-Z\s\.]+$", cleaned):
        raise ValueError("Name must contain only alphabets, spaces, and dots")
    return cleaned


def validate_password(v: str) -> str:
    if len(v) < 8:
        raise ValueError("Password must be at least 8 characters")
    if len(v.encode("utf-8")) > 72:
        raise ValueError("Password must not exceed 72 bytes")
    if not re.search(r"[A-Z]", v):
        raise ValueError("Password must contain at least one uppercase letter")
    if not re.search(r"[a-z]", v):
        raise ValueError("Password must contain at least one lowercase letter")
    if not re.search(r"\d", v):
        raise ValueError("Password must contain at least one number")
    if not re.search(r'[!@#$%^&*(),.?":{}|<>_\-]', v):
        raise ValueError("Password must contain at least one special character")
    return v


def validate_otp(v: str) -> str:
    cleaned = str(v).strip()
    if not re.match(r"^\d{6}$", cleaned):
        raise ValueError("OTP must be a 6-digit code")
    return cleaned


# ─── Auth Schemas ─────────────────────────────────────────────────────────────

class LoginRequest(BaseModel):
    ic_number: str
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("ic_number")
    @classmethod
    def check_ic(cls, v: str) -> str:
        return validate_ic_number(v)


class TokenResponse(BaseModel):
    access_token: Optional[str] = None
    refresh_token: Optional[str] = None
    token_type: str = "bearer"
    is_profile_completed: bool = False
    must_change_password: bool = False
    face_registered: Optional[bool] = None
    requires_2fa: bool = False
    message: Optional[str] = None
    ic_number: Optional[str] = None


class RefreshRequest(BaseModel):
    refresh_token: str = Field(..., min_length=10, max_length=2048)


class CompleteProfileRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=255)
    email: EmailStr
    mobile: str
    avatar_url: Optional[str] = None

    @field_validator("full_name")
    @classmethod
    def check_name(cls, v: str) -> str:
        return validate_name(v)

    @field_validator("mobile")
    @classmethod
    def check_mobile(cls, v: str) -> str:
        res = validate_mobile(v)
        if not res:
            raise ValueError("Mobile number is required")
        return res

    @field_validator("avatar_url")
    @classmethod
    def check_avatar(cls, v: Optional[str]) -> Optional[str]:
        return validate_safe_url(v)


class ChangePasswordRequest(BaseModel):
    new_password: str
    otp: str

    @field_validator("new_password")
    @classmethod
    def check_password(cls, v: str) -> str:
        return validate_password(v)

    @field_validator("otp")
    @classmethod
    def check_otp(cls, v: str) -> str:
        return validate_otp(v)


class ForgotPasswordRequest(BaseModel):
    ic_number: str
    method: Literal["email", "mobile"] = "email"

    @field_validator("ic_number")
    @classmethod
    def check_ic(cls, v: str) -> str:
        return validate_ic_number(v)


class VerifyOTPRequest(BaseModel):
    ic_number: str
    otp: str
    new_password: str

    @field_validator("ic_number")
    @classmethod
    def check_ic(cls, v: str) -> str:
        return validate_ic_number(v)

    @field_validator("otp")
    @classmethod
    def check_otp(cls, v: str) -> str:
        return validate_otp(v)

    @field_validator("new_password")
    @classmethod
    def check_password(cls, v: str) -> str:
        return validate_password(v)


class VerifyOTPOnlyRequest(BaseModel):
    otp: str

    @field_validator("otp")
    @classmethod
    def check_otp(cls, v: str) -> str:
        return validate_otp(v)


class RequestOTPRequest(BaseModel):
    mobile: str

    @field_validator("mobile")
    @classmethod
    def check_mobile(cls, v: str) -> str:
        res = validate_mobile(v)
        if not res:
            raise ValueError("Mobile number is required")
        return res


class RegisterRequest(BaseModel):
    ic_number: str
    full_name: str
    email: EmailStr
    mobile: str
    password: str
    otp: str

    @field_validator("ic_number")
    @classmethod
    def check_ic(cls, v: str) -> str:
        return validate_ic_number(v)

    @field_validator("full_name")
    @classmethod
    def check_name(cls, v: str) -> str:
        return validate_name(v)

    @field_validator("mobile")
    @classmethod
    def check_mobile(cls, v: str) -> str:
        res = validate_mobile(v)
        if not res:
            raise ValueError("Mobile number is required")
        return res

    @field_validator("password")
    @classmethod
    def check_password(cls, v: str) -> str:
        return validate_password(v)

    @field_validator("otp")
    @classmethod
    def check_otp(cls, v: str) -> str:
        return validate_otp(v)


# ─── User & Role Schemas ─────────────────────────────────────────────────────

class RoleOut(BaseModel):
    id: int
    name: str
    description: Optional[str] = None

    class Config:
        from_attributes = True


class UserOut(BaseModel):
    id: int
    ic_number: str
    full_name: str
    email: Optional[str] = None
    mobile: Optional[str] = None
    avatar_url: Optional[str] = None
    role: Optional[RoleOut] = None
    is_active: bool
    is_profile_completed: bool
    must_change_password: bool = False
    created_at: Optional[datetime] = None

    @model_validator(mode="before")
    @classmethod
    def normalize_fields(cls, data: Any) -> Any:
        if isinstance(data, dict):
            data = dict(data)
            data.pop("password_hash", None)
            role_info = data.get("role")
            if isinstance(role_info, list) and len(role_info) > 0:
                data["role"] = role_info[0]
            elif isinstance(role_info, list) and len(role_info) == 0:
                data["role"] = None

            data["is_active"] = bool(data.get("is_active", False))
            data["is_profile_completed"] = bool(data.get("is_profile_completed", False))
            data["must_change_password"] = bool(data.get("must_change_password", False))
        return data

    class Config:
        from_attributes = True


class UserUpdate(BaseModel):
    full_name: Optional[str] = None
    email: Optional[EmailStr] = None
    mobile: Optional[str] = None
    avatar_url: Optional[str] = None
    is_active: Optional[bool] = None
    role_id: Optional[int] = Field(None, ge=1)

    @field_validator("full_name")
    @classmethod
    def check_name(cls, v: Optional[str]) -> Optional[str]:
        if v is not None:
            return validate_name(v)
        return v

    @field_validator("mobile")
    @classmethod
    def check_mobile(cls, v: Optional[str]) -> Optional[str]:
        return validate_mobile(v)

    @field_validator("avatar_url")
    @classmethod
    def check_avatar(cls, v: Optional[str]) -> Optional[str]:
        return validate_safe_url(v)


class AdminUserCreate(BaseModel):
    ic_number: str
    full_name: str
    email: EmailStr
    mobile: str
    password: str
    role_name: Literal["admin", "super_admin", "faculty", "mentor", "student"]

    @field_validator("ic_number")
    @classmethod
    def check_ic(cls, v: str) -> str:
        return validate_ic_number(v)

    @field_validator("full_name")
    @classmethod
    def check_name(cls, v: str) -> str:
        return validate_name(v)

    @field_validator("mobile")
    @classmethod
    def check_mobile(cls, v: str) -> str:
        res = validate_mobile(v)
        if not res:
            raise ValueError("Mobile number is required")
        return res

    @field_validator("password")
    @classmethod
    def check_password(cls, v: str) -> str:
        return validate_password(v)


# ─── Student Schemas ──────────────────────────────────────────────────────────

class StudentCreate(BaseModel):
    ic_number: str
    full_name: str
    department: str = Field(..., min_length=2, max_length=100)
    year: int = Field(..., ge=1, le=5)
    semester: Optional[int] = Field(None, ge=1, le=10)
    section: Optional[str] = Field(None, max_length=50)
    mentor_name: Optional[str] = Field(None, max_length=255)
    team_id: Optional[int] = Field(None, ge=1)
    password: Optional[str] = None

    @field_validator("ic_number")
    @classmethod
    def check_ic(cls, v: str) -> str:
        return validate_ic_number(v)

    @field_validator("full_name")
    @classmethod
    def check_name(cls, v: str) -> str:
        return validate_name(v)

    @field_validator("department", "section", "mentor_name")
    @classmethod
    def check_text(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=255, allow_newlines=False)

    @field_validator("password")
    @classmethod
    def check_password(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v.strip() != "":
            return validate_password(v)
        return None


class StudentUpdate(BaseModel):
    full_name: Optional[str] = None
    department: Optional[str] = Field(None, max_length=100)
    year: Optional[int] = Field(None, ge=1, le=5)
    semester: Optional[int] = Field(None, ge=1, le=10)
    section: Optional[str] = Field(None, max_length=50)
    mentor_name: Optional[str] = Field(None, max_length=255)
    team_id: Optional[int] = Field(None, ge=1)
    is_active: Optional[bool] = None
    resume_url: Optional[str] = None
    resume_data: Optional[Any] = None
    linkedin_url: Optional[str] = None
    github_url: Optional[str] = None
    portfolio_url: Optional[str] = None
    skills: Optional[List[str]] = Field(None, max_length=50)
    bio: Optional[str] = None
    achievements: Optional[List[dict]] = Field(None, max_length=50)
    certifications: Optional[List[dict]] = Field(None, max_length=50)

    @field_validator("full_name")
    @classmethod
    def check_name(cls, v: Optional[str]) -> Optional[str]:
        if v is not None:
            return validate_name(v)
        return v

    @field_validator("department", "section", "mentor_name")
    @classmethod
    def check_short_text(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=255, allow_newlines=False)

    @field_validator("bio")
    @classmethod
    def check_bio(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=2000, allow_newlines=True)

    @field_validator("resume_url", "linkedin_url", "github_url", "portfolio_url")
    @classmethod
    def check_urls(cls, v: Optional[str]) -> Optional[str]:
        return validate_safe_url(v)

    @field_validator("skills")
    @classmethod
    def check_skills(cls, v: Optional[List[str]]) -> Optional[List[str]]:
        if v is None:
            return None
        cleaned = []
        for s in v:
            item = sanitize_optional_text(s, max_length=60, allow_newlines=False)
            if item:
                cleaned.append(item)
        return cleaned


class StudentOut(BaseModel):
    id: int
    user_id: int
    department: str
    year: int
    semester: Optional[int] = None
    section: Optional[str] = None
    mentor_name: Optional[str] = None
    team_id: Optional[int] = None
    resume_url: Optional[str] = None
    resume_data: Optional[Any] = None
    linkedin_url: Optional[str] = None
    github_url: Optional[str] = None
    portfolio_url: Optional[str] = None
    skills: Optional[List[str]] = None
    bio: Optional[str] = None
    achievements: Optional[List[dict]] = None
    certifications: Optional[List[dict]] = None
    team: Optional["TeamOut"] = None
    user: Optional[UserOut] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


# ─── Team Schemas ─────────────────────────────────────────────────────────────

class TeamCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=255)
    description: Optional[str] = None
    department: Optional[str] = None
    mentor_name: Optional[str] = None
    student_ids: Optional[List[int]] = Field(default_factory=list, max_length=100)

    @field_validator("name", "department", "mentor_name")
    @classmethod
    def check_short(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=255, allow_newlines=False)

    @field_validator("description")
    @classmethod
    def check_desc(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=2000)


class TeamUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=255)
    description: Optional[str] = None
    department: Optional[str] = None
    mentor_name: Optional[str] = None
    student_ids: Optional[List[int]] = Field(None, max_length=100)

    @field_validator("name", "department", "mentor_name")
    @classmethod
    def check_short(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=255, allow_newlines=False)

    @field_validator("description")
    @classmethod
    def check_desc(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=2000)


class TeamOut(BaseModel):
    id: int
    name: str
    description: Optional[str] = None
    department: Optional[str] = None
    mentor_name: Optional[str] = None
    member_count: Optional[int] = 0
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


# ─── Project Schemas ──────────────────────────────────────────────────────────

class ProjectCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=255)
    description: Optional[str] = None
    category: Optional[str] = None
    team_id: Optional[int] = Field(None, ge=1)
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    problem_statement: Optional[str] = None
    proposed_solution: Optional[str] = None
    development_stage: Optional[str] = "Ideation"
    technologies_used: Optional[List[str]] = Field(default_factory=list, max_length=50)

    @field_validator("title", "category", "development_stage")
    @classmethod
    def check_short(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=255, allow_newlines=False)

    @field_validator("description", "problem_statement", "proposed_solution")
    @classmethod
    def check_long(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=5000)

    @field_validator("technologies_used")
    @classmethod
    def check_tech(cls, v: Optional[List[str]]) -> Optional[List[str]]:
        if v is None:
            return []
        return [t for t in (sanitize_optional_text(x, max_length=60, allow_newlines=False) for x in v) if t]


class ProjectUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=2, max_length=255)
    description: Optional[str] = None
    status: Optional[str] = None
    category: Optional[str] = None
    progress: Optional[int] = Field(None, ge=0, le=100)
    remarks: Optional[str] = None
    end_date: Optional[date] = None
    problem_statement: Optional[str] = None
    proposed_solution: Optional[str] = None
    development_stage: Optional[str] = None
    technologies_used: Optional[List[str]] = Field(None, max_length=50)

    @field_validator("title", "status", "category", "development_stage")
    @classmethod
    def check_short(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=255, allow_newlines=False)

    @field_validator("description", "remarks", "problem_statement", "proposed_solution")
    @classmethod
    def check_long(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=5000)

    @field_validator("technologies_used")
    @classmethod
    def check_tech(cls, v: Optional[List[str]]) -> Optional[List[str]]:
        if v is None:
            return None
        return [t for t in (sanitize_optional_text(x, max_length=60, allow_newlines=False) for x in v) if t]


class ProjectOut(BaseModel):
    id: int
    title: str
    description: Optional[str] = None
    status: str
    category: Optional[str] = None
    team_id: Optional[int] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    progress: int
    remarks: Optional[str] = None
    problem_statement: Optional[str] = None
    proposed_solution: Optional[str] = None
    development_stage: Optional[str] = None
    technologies_used: Optional[List[str]] = None
    team: Optional[TeamOut] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class SubmissionCreate(BaseModel):
    submission_type: Literal["report", "document", "presentation", "source_code"]
    title: str = Field(..., min_length=2, max_length=255)
    description: Optional[str] = None
    file_url: Optional[str] = None

    @field_validator("title")
    @classmethod
    def check_title(cls, v: str) -> str:
        res = sanitize_text(v, max_length=255, allow_newlines=False)
        if not res or len(res) < 2:
            raise ValueError("Title is required")
        return res

    @field_validator("description")
    @classmethod
    def check_desc(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=3000)

    @field_validator("file_url")
    @classmethod
    def check_url(cls, v: Optional[str]) -> Optional[str]:
        return validate_safe_url(v)


class SubmissionReview(BaseModel):
    status: Literal["approved", "rejected", "revision_requested"]
    admin_comments: Optional[str] = None

    @field_validator("admin_comments")
    @classmethod
    def check_comments(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=2000)


class SubmissionOut(BaseModel):
    id: int
    project_id: int
    submitted_by: int
    submission_type: str
    title: str
    description: Optional[str] = None
    file_url: Optional[str] = None
    status: str
    admin_comments: Optional[str] = None
    submitted_at: Optional[datetime] = None
    reviewed_at: Optional[datetime] = None
    submitter: Optional[UserOut] = None

    class Config:
        from_attributes = True


# ─── Dynamic Form Schemas ────────────────────────────────────────────────────

class FormFieldSchema(BaseModel):
    id: str
    type: str
    label: str
    placeholder: Optional[str] = None
    required: bool = False
    options: Optional[List[str]] = None
    validation: Optional[dict] = None
    default_value: Optional[str] = None


class QuestionOptionSchema(BaseModel):
    id: Optional[int] = None
    option_text: str = Field(..., min_length=1, max_length=500)
    order_no: int = 0

    @field_validator("option_text")
    @classmethod
    def check_opt(cls, v: str) -> str:
        res = sanitize_text(v, max_length=500, allow_newlines=False)
        if not res:
            raise ValueError("Option text cannot be empty")
        return res


class FormQuestionSchema(BaseModel):
    id: Optional[int] = None
    question: str = Field(..., min_length=1, max_length=1000)
    type: str = Field(..., max_length=60)
    required: bool = False
    order_no: int = 0
    validation: dict = {}
    logic: dict = {}
    options: Optional[List[QuestionOptionSchema]] = Field(default_factory=list, max_length=50)

    @field_validator("question")
    @classmethod
    def check_q(cls, v: str) -> str:
        res = sanitize_text(v, max_length=1000)
        if not res:
            raise ValueError("Question cannot be empty")
        return res


class FormCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=255)
    description: Optional[str] = None
    category: str = Field("Survey", max_length=100)
    status: Literal["Draft", "Published", "Closed"] = "Published"
    settings: dict = {}
    publish_date: Optional[datetime] = None
    close_date: Optional[datetime] = None
    questions: List[FormQuestionSchema] = Field(default_factory=list, max_length=100)

    @field_validator("title", "category")
    @classmethod
    def check_short(cls, v: str) -> str:
        res = sanitize_text(v, max_length=255, allow_newlines=False)
        if not res:
            raise ValueError("Field cannot be empty")
        return res

    @field_validator("description")
    @classmethod
    def check_desc(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=5000)

    @model_validator(mode="after")
    def check_dates(self) -> "FormCreate":
        if self.publish_date and self.close_date and self.close_date <= self.publish_date:
            raise ValueError("Close date must be after publish date")
        return self


class FormUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=2, max_length=255)
    description: Optional[str] = None
    category: Optional[str] = Field(None, max_length=100)
    status: Optional[Literal["Draft", "Published", "Closed"]] = None
    settings: Optional[dict] = None
    publish_date: Optional[datetime] = None
    close_date: Optional[datetime] = None
    questions: Optional[List[FormQuestionSchema]] = Field(None, max_length=100)

    @field_validator("title", "category")
    @classmethod
    def check_short(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=255, allow_newlines=False)

    @field_validator("description")
    @classmethod
    def check_desc(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=5000)


class FormOut(BaseModel):
    id: int
    title: str
    description: Optional[str] = None
    category: Optional[str] = None
    status: Optional[str] = None
    settings: Optional[dict] = None
    created_by: Optional[int] = None
    created_at: Optional[datetime] = None
    publish_date: Optional[datetime] = None
    close_date: Optional[datetime] = None
    questions: Optional[List[dict]] = None
    response_count: Optional[int] = 0

    class Config:
        from_attributes = True


class FormResponseAnswer(BaseModel):
    question_id: int = Field(..., ge=1)
    answer: Optional[str] = None
    file_path: Optional[str] = None

    @field_validator("answer")
    @classmethod
    def check_answer(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=10000)

    @field_validator("file_path")
    @classmethod
    def check_file_path(cls, v: Optional[str]) -> Optional[str]:
        return validate_safe_url(v)


class FormResponseCreate(BaseModel):
    answers: List[FormResponseAnswer] = Field(..., max_length=100)


class FormResponseOut(BaseModel):
    id: int
    form_id: int
    student_id: int
    status: str
    submitted_at: Optional[datetime] = None
    student: Optional[dict] = None
    answers: Optional[List[dict]] = None

    class Config:
        from_attributes = True


# ─── Weekly Report Schemas ────────────────────────────────────────────────────

class WeeklyReportCreate(BaseModel):
    week_number: int = Field(..., ge=1, le=52)
    work_completed: str = Field(..., min_length=3, max_length=5000)
    challenges: Optional[str] = None
    next_plan: Optional[str] = None
    attachments: Optional[List[str]] = Field(default_factory=list, max_length=10)

    @field_validator("work_completed")
    @classmethod
    def check_work(cls, v: str) -> str:
        res = sanitize_text(v, max_length=5000)
        if not res or len(res) < 3:
            raise ValueError("Work completed must be at least 3 characters")
        return res

    @field_validator("challenges", "next_plan")
    @classmethod
    def check_long(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=5000)

    @field_validator("attachments")
    @classmethod
    def check_attachments(cls, v: Optional[List[str]]) -> Optional[List[str]]:
        if not v:
            return []
        return [u for u in (validate_safe_url(x) for x in v) if u]


class WeeklyReportReview(BaseModel):
    status: Literal["approved", "revision_requested"]
    admin_comments: Optional[str] = None

    @field_validator("admin_comments")
    @classmethod
    def check_comments(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=2000)


class WeeklyReportOut(BaseModel):
    id: int
    student_id: int
    week_number: int
    work_completed: str
    challenges: Optional[str] = None
    next_plan: Optional[str] = None
    attachments: Optional[List[str]] = []
    status: str
    admin_comments: Optional[str] = None
    submitted_at: Optional[datetime] = None
    reviewed_at: Optional[datetime] = None
    student: Optional[StudentOut] = None

    class Config:
        from_attributes = True


# ─── Announcement Schemas ────────────────────────────────────────────────────

class AnnouncementCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=255)
    description: str = Field(..., min_length=2, max_length=5000)
    attachment_url: Optional[str] = None
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    expiry_date: Optional[datetime] = None

    @field_validator("title")
    @classmethod
    def check_title(cls, v: str) -> str:
        res = sanitize_text(v, max_length=255, allow_newlines=False)
        if not res or len(res) < 2:
            raise ValueError("Title is required")
        return res

    @field_validator("description")
    @classmethod
    def check_desc(cls, v: str) -> str:
        res = sanitize_text(v, max_length=5000)
        if not res or len(res) < 2:
            raise ValueError("Description is required")
        return res

    @field_validator("attachment_url")
    @classmethod
    def check_url(cls, v: Optional[str]) -> Optional[str]:
        return validate_safe_url(v)


class AnnouncementOut(BaseModel):
    id: int
    title: str
    description: str
    attachment_url: Optional[str] = None
    priority: str
    expiry_date: Optional[datetime] = None
    created_by: Optional[int] = None
    creator: Optional[UserOut] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


# ─── Meeting Schemas ─────────────────────────────────────────────────────────

class MeetingCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=255)
    agenda: Optional[str] = None
    date: datetime
    duration_minutes: int = Field(60, ge=5, le=480)
    meeting_link: Optional[str] = None
    documents: Optional[List[str]] = Field(default_factory=list, max_length=20)
    invite_user_ids: Optional[List[int]] = Field(default_factory=list, max_length=500)
    invite_team_ids: Optional[List[int]] = Field(default_factory=list, max_length=100)

    @field_validator("title")
    @classmethod
    def check_title(cls, v: str) -> str:
        res = sanitize_text(v, max_length=255, allow_newlines=False)
        if not res or len(res) < 2:
            raise ValueError("Title is required")
        return res

    @field_validator("agenda")
    @classmethod
    def check_agenda(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=5000)

    @field_validator("meeting_link")
    @classmethod
    def check_link(cls, v: Optional[str]) -> Optional[str]:
        return validate_safe_url(v)

    @field_validator("documents")
    @classmethod
    def check_docs(cls, v: Optional[List[str]]) -> Optional[List[str]]:
        if not v:
            return []
        return [u for u in (validate_safe_url(x) for x in v) if u]


class MeetingUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=2, max_length=255)
    agenda: Optional[str] = None
    date: Optional[datetime] = None
    duration_minutes: Optional[int] = Field(None, ge=5, le=480)
    meeting_link: Optional[str] = None
    documents: Optional[List[str]] = Field(None, max_length=20)
    recording_url: Optional[str] = None

    @field_validator("title")
    @classmethod
    def check_title(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=255, allow_newlines=False)

    @field_validator("agenda")
    @classmethod
    def check_agenda(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=5000)

    @field_validator("meeting_link", "recording_url")
    @classmethod
    def check_urls(cls, v: Optional[str]) -> Optional[str]:
        return validate_safe_url(v)

    @field_validator("documents")
    @classmethod
    def check_docs(cls, v: Optional[List[str]]) -> Optional[List[str]]:
        if v is None:
            return None
        return [u for u in (validate_safe_url(x) for x in v) if u]


class MeetingOut(BaseModel):
    id: int
    title: str
    agenda: Optional[str] = None
    date: datetime
    duration_minutes: int
    meeting_link: Optional[str] = None
    documents: Optional[List[str]] = []
    recording_url: Optional[str] = None
    created_by: Optional[int] = None
    creator: Optional[UserOut] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


# ─── Event Schemas ────────────────────────────────────────────────────────────

class EventCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=255)
    description: Optional[str] = None
    event_type: str = Field(..., min_length=2, max_length=50)
    date: datetime
    end_date: Optional[datetime] = None
    venue: Optional[str] = None
    max_participants: Optional[int] = Field(None, ge=1, le=100000)
    image_url: Optional[str] = None

    @field_validator("title", "event_type", "venue")
    @classmethod
    def check_short(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=255, allow_newlines=False)

    @field_validator("description")
    @classmethod
    def check_desc(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=5000)

    @field_validator("image_url")
    @classmethod
    def check_url(cls, v: Optional[str]) -> Optional[str]:
        return validate_safe_url(v)


class EventUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=2, max_length=255)
    description: Optional[str] = None
    event_type: Optional[str] = Field(None, min_length=2, max_length=50)
    date: Optional[datetime] = None
    end_date: Optional[datetime] = None
    venue: Optional[str] = None
    max_participants: Optional[int] = Field(None, ge=1, le=100000)
    status: Optional[str] = Field(None, max_length=50)

    @field_validator("title", "event_type", "venue", "status")
    @classmethod
    def check_short(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=255, allow_newlines=False)

    @field_validator("description")
    @classmethod
    def check_desc(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_optional_text(v, max_length=5000)


class EventOut(BaseModel):
    id: int
    title: str
    description: Optional[str] = None
    event_type: str
    date: datetime
    end_date: Optional[datetime] = None
    venue: Optional[str] = None
    max_participants: Optional[int] = None
    status: str
    image_url: Optional[str] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


# ─── Notification Schemas ────────────────────────────────────────────────────

class NotificationOut(BaseModel):
    id: int
    title: str
    message: str
    notification_type: str
    is_read: bool
    link: Optional[str] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


# ─── Pagination ───────────────────────────────────────────────────────────────

class PaginatedResponse(BaseModel):
    items: List[Any]
    total: int
    page: int
    size: int
    pages: int


# ─── Dashboard Schemas ────────────────────────────────────────────────────────

class AdminDashboardStats(BaseModel):
    total_students: int
    total_teams: int
    total_projects: int
    active_projects: int
    completed_projects: int
    pending_reviews: int
    students_present_today: int
    students_absent_today: int
    attendance_percentage: float
    forms_pending: int
    upcoming_meetings: int
    total_events: int
    unread_notifications: int = 0
    new_registrations_today: int = 0


class StudentDashboardData(BaseModel):
    user: Optional[UserOut] = None
    student: Optional[StudentOut] = None
    team: Optional[TeamOut] = None
    project: Optional[ProjectOut] = None
    attendance_percentage: float = 0.0
    weekly_progress: Optional[dict] = None
    pending_forms: int = 0
    upcoming_meetings: int = 0
    recent_notifications: List[NotificationOut] = []
