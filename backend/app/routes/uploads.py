from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse

from app.core.config import settings
from app.core.exceptions import ValidationError
from app.core.security import get_current_user
from app.services import upload_service

router = APIRouter(prefix="/api/uploads", tags=["Uploads"])


@router.post("", status_code=201)
async def upload_file(
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user),
):
    """Validate and upload an allowed image/document file."""
    max_bytes = settings.MAX_FILE_SIZE
    chunks = []
    total_read = 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total_read += len(chunk)
        if total_read > max_bytes:
            raise ValidationError(
                f"File too large. Maximum allowed size is {max_bytes // (1024 * 1024)} MB."
            )
        chunks.append(chunk)

    file_bytes = b"".join(chunks)
    if not file_bytes:
        raise ValidationError("Uploaded file is empty.")

    return upload_service.upload_file(file_bytes, file.filename or "", current_user)


@router.get("/{filename}")
def get_uploaded_file(
    filename: str,
    current_user: dict = Depends(get_current_user),
):
    """Serve locally stored uploads only to authenticated users with safe headers."""
    filepath, media_type, is_image = upload_service.resolve_local_upload(filename)
    disposition = "inline" if is_image else "attachment"
    headers = {
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": f'{disposition}; filename="{filename}"',
        "Cache-Control": "private, max-age=3600",
    }
    return FileResponse(path=filepath, media_type=media_type, headers=headers)
