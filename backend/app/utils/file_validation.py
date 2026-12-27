"""Secure image upload validation and path-traversal protection."""

import io
import os
import uuid
from pathlib import Path
from fastapi import UploadFile
from PIL import Image, UnidentifiedImageError

from app.utils.exceptions import AppHTTPException

ALLOWED_IMAGE_FORMATS = {
    "JPEG": ".jpg",
    "PNG": ".png",
    "WEBP": ".webp",
}

ALLOWED_CONTENT_TYPES = {
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
}


def _is_within_directory(base_dir: Path, target_path: Path) -> bool:
    base_resolved = str(base_dir.resolve())
    target_resolved = str(target_path.resolve())
    try:
        return os.path.commonpath([base_resolved, target_resolved]) == base_resolved
    except ValueError:
        return False


async def save_validated_image(
    upload_file: UploadFile,
    upload_dir: Path,
    max_size_bytes: int,
) -> str:
    """Validate content-type, size, and actual decoded image bytes, then store safely.

    Returns the normalized relative storage filename inside `upload_dir`.
    """
    if upload_file.content_type and upload_file.content_type.lower() not in ALLOWED_CONTENT_TYPES:
        raise AppHTTPException(
            status_code=415,
            error_code="UNSUPPORTED_MEDIA_TYPE",
            message="Only JPEG, PNG, and WebP images are supported.",
        )

    # Read up to max_size_bytes + 1 in chunks to enforce limit cleanly
    chunks = []
    total_read = 0
    chunk_size = 256 * 1024
    while True:
        chunk = await upload_file.read(chunk_size)
        if not chunk:
            break
        total_read += len(chunk)
        if total_read > max_size_bytes:
            raise AppHTTPException(
                status_code=413,
                error_code="FILE_TOO_LARGE",
                message=f"Uploaded image exceeds maximum allowed size of {max_size_bytes // (1024 * 1024)} MB.",
            )
        chunks.append(chunk)

    raw_bytes = b"".join(chunks)
    if not raw_bytes:
        raise AppHTTPException(
            status_code=400,
            error_code="EMPTY_FILE",
            message="Uploaded image file is empty.",
        )

    # Verify actual image headers and pixel integrity using Pillow
    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            img_format = (img.format or "").upper()
            img.verify()
        if img_format not in ALLOWED_IMAGE_FORMATS:
            raise AppHTTPException(
                status_code=415,
                error_code="UNSUPPORTED_MEDIA_TYPE",
                message="File content is not a valid JPEG, PNG, or WebP image.",
            )
        # Re-open to ensure pixel decoding succeeds
        with Image.open(io.BytesIO(raw_bytes)) as img2:
            img2.load()
    except AppHTTPException:
        raise
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise AppHTTPException(
            status_code=415,
            error_code="INVALID_IMAGE",
            message="Uploaded file is corrupted or not a valid image.",
        ) from exc

    upload_dir.mkdir(parents=True, exist_ok=True)
    safe_filename = f"{uuid.uuid4().hex}{ALLOWED_IMAGE_FORMATS[img_format]}"
    dest_path = (upload_dir / safe_filename).resolve()

    if not _is_within_directory(upload_dir, dest_path):
        raise AppHTTPException(
            status_code=400,
            error_code="INVALID_PATH",
            message="Invalid image storage path.",
        )

    dest_path.write_bytes(raw_bytes)
    return safe_filename


def resolve_stored_image_path(stored_filename: str, upload_dir: Path) -> Path:
    """Resolve a stored upload filename strictly inside `upload_dir`."""
    if not stored_filename:
        raise AppHTTPException(
            status_code=404,
            error_code="IMAGE_NOT_FOUND",
            message="No image is attached to this report.",
        )
    # Strip any accidental directory components and check traversal
    candidate_name = Path(stored_filename).name
    if candidate_name != stored_filename or ".." in stored_filename:
        raise AppHTTPException(
            status_code=400,
            error_code="INVALID_PATH",
            message="Invalid image path.",
        )
    full_path = (upload_dir / candidate_name).resolve()
    if not _is_within_directory(upload_dir, full_path) or not full_path.is_file():
        raise AppHTTPException(
            status_code=404,
            error_code="IMAGE_NOT_FOUND",
            message="Image file could not be located.",
        )
    return full_path
