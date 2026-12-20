import logging
import os
import re
from pathlib import Path
from typing import Any, Dict, Tuple
import uuid

from app.core.config import settings
from app.core.exceptions import BusinessLogicError, NotFoundError, ValidationError

logger = logging.getLogger("icms.uploads")

_SAFE_FILENAME_RE = re.compile(r"^[a-f0-9]{32}\.[a-z0-9]{2,5}$")

_ALLOWED_EXTENSIONS = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
}

_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}


def _validate_magic_bytes(ext: str, data: bytes) -> bool:
    if ext in (".jpg", ".jpeg"):
        return data.startswith(b"\xff\xd8\xff")
    if ext == ".png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    if ext == ".webp":
        return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    if ext == ".pdf":
        return data.startswith(b"%PDF-")
    if ext in (".docx", ".pptx"):
        return data.startswith(b"PK\x03\x04")
    if ext in (".doc", ".ppt"):
        return data.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1")
    return False


def upload_file(file_bytes: bytes, filename: str, current_user: dict) -> Dict[str, Any]:
    if len(file_bytes) > settings.MAX_FILE_SIZE:
        raise ValidationError(
            f"File size exceeds maximum limit of {settings.MAX_FILE_SIZE // (1024 * 1024)} MB."
        )

    ext = Path(filename or "").suffix.lower()
    if ext not in _ALLOWED_EXTENSIONS:
        raise ValidationError(
            "Unsupported file type. Allowed types: JPG, PNG, WEBP, PDF, DOC, DOCX, PPT, PPTX."
        )

    if not _validate_magic_bytes(ext, file_bytes):
        raise ValidationError("File contents do not match the declared file extension.")

    new_filename = f"{uuid.uuid4().hex}{ext}"

    upload_dir = Path(settings.UPLOAD_DIR).resolve()
    upload_dir.mkdir(parents=True, exist_ok=True)
    filepath = (upload_dir / new_filename).resolve()
    if filepath.parent != upload_dir:
        raise ValidationError("Invalid upload destination path.")

    try:
        with open(filepath, "wb") as buffer:
            buffer.write(file_bytes)
    except Exception as e:
        logger.error("Could not save upload locally: %s", type(e).__name__)
        raise BusinessLogicError("Could not save uploaded file.", status_code=500)

    if ext in _IMAGE_EXTENSIONS:
        try:
            from app.services.google_drive import upload_image_to_drive

            _, public_url = upload_image_to_drive(file_bytes, new_filename)
            try:
                if filepath.exists():
                    filepath.unlink()
            except Exception as e:
                logger.warning("Could not delete temp file: %s", type(e).__name__)

            return {
                "file_url": public_url,
                "filename": new_filename,
                "storage": "google_drive",
            }
        except Exception as drive_err:
            logger.warning("Google Drive upload unavailable, keeping local file: %s", type(drive_err).__name__)

    return {
        "file_url": f"/api/uploads/{new_filename}",
        "filename": new_filename,
        "storage": "local",
    }


def resolve_local_upload(filename: str) -> Tuple[Path, str, bool]:
    if not _SAFE_FILENAME_RE.match(filename):
        raise ValidationError("Invalid filename.")

    upload_dir = Path(settings.UPLOAD_DIR).resolve()
    filepath = (upload_dir / filename).resolve()
    if filepath.parent != upload_dir or not filepath.is_file():
        raise NotFoundError("File not found.")

    ext = filepath.suffix.lower()
    if ext not in _ALLOWED_EXTENSIONS:
        raise NotFoundError("File not found.")

    return filepath, _ALLOWED_EXTENSIONS[ext], ext in _IMAGE_EXTENSIONS
