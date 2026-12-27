"""Lost and Found item CRUD and secure image upload/download routes."""

import json
from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status
from fastapi.encoders import jsonable_encoder
from fastapi.responses import FileResponse
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_ai_service, get_current_user
from app.models.user import User
from app.schemas.item import (
    ItemCreateParsed,
    ItemReportType,
    ItemResponse,
    ItemStatus,
    ItemUpdateRequest,
)
from app.services import item_service, matching_service
from app.services.ai_agent_service import AIAgentService
from app.utils.exceptions import AppHTTPException
from app.utils.file_validation import resolve_stored_image_path, save_validated_image
from app.utils.pagination import PaginatedResponse, build_pagination_meta
from core.schemas import ItemAttributes, PrivateFeature

router = APIRouter(prefix="/items", tags=["Items"])


def _parse_item_form(
    item_name: str,
    description: str,
    category: Optional[str],
    color: Optional[str],
    brand: Optional[str],
    identifying_features: Optional[str],
    private_features: Optional[str],
    location: Optional[str],
    location_category: Optional[str],
    location_description: Optional[str],
    latitude: Optional[float],
    longitude: Optional[float],
    event_time: Optional[datetime],
) -> ItemCreateParsed:
    parsed_attrs = ItemAttributes()
    if identifying_features and identifying_features.strip():
        try:
            raw_json = json.loads(identifying_features)
            if isinstance(raw_json, dict):
                parsed_attrs = ItemAttributes.model_validate(raw_json)
            elif isinstance(raw_json, list):
                parsed_attrs = ItemAttributes(accessories=[str(x) for x in raw_json])
            else:
                raise ValueError("identifying_features must be a JSON object or list.")
        except (json.JSONDecodeError, ValidationError, ValueError) as exc:
            raise AppHTTPException(
                status_code=422,
                error_code="INVALID_IDENTIFYING_FEATURES",
                message=f"Invalid identifying_features JSON: {exc}",
            ) from exc

    parsed_private = []
    if private_features and private_features.strip():
        try:
            raw_pf = json.loads(private_features)
            if not isinstance(raw_pf, list):
                raise ValueError("private_features must be a JSON array.")
            parsed_private = [PrivateFeature.model_validate(pf) for pf in raw_pf]
        except (json.JSONDecodeError, ValidationError, ValueError) as exc:
            raise AppHTTPException(
                status_code=422,
                error_code="INVALID_PRIVATE_FEATURES",
                message=f"Invalid private_features JSON: {exc}",
            ) from exc

    try:
        return ItemCreateParsed(
            item_name=item_name,
            category=category,
            description=description,
            color=color,
            brand=brand,
            identifying_features=parsed_attrs,
            private_features=parsed_private,
            location=location,
            location_category=location_category,
            location_description=location_description,
            latitude=latitude,
            longitude=longitude,
            event_time=event_time,
        )
    except ValidationError as exc:
        raise AppHTTPException(
            status_code=422,
            error_code="VALIDATION_ERROR",
            message="Invalid item report payload.",
            details={"errors": jsonable_encoder(exc.errors())},
        ) from exc


@router.post(
    "/lost",
    response_model=ItemResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Report a lost item with optional validated image upload",
)
async def create_lost_item(
    item_name: str = Form(...),
    description: str = Form(...),
    category: Optional[str] = Form(default=None),
    color: Optional[str] = Form(default=None),
    brand: Optional[str] = Form(default=None),
    identifying_features: Optional[str] = Form(default=None),
    private_features: Optional[str] = Form(default=None),
    location: Optional[str] = Form(default=None),
    location_category: Optional[str] = Form(default=None),
    location_description: Optional[str] = Form(default=None),
    latitude: Optional[float] = Form(default=None),
    longitude: Optional[float] = Form(default=None),
    event_time: Optional[datetime] = Form(default=None),
    image: Optional[UploadFile] = File(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ai_service: AIAgentService = Depends(get_ai_service),
    settings: Settings = Depends(get_settings),
) -> ItemResponse:
    parsed = _parse_item_form(
        item_name=item_name,
        description=description,
        category=category,
        color=color,
        brand=brand,
        identifying_features=identifying_features,
        private_features=private_features,
        location=location,
        location_category=location_category,
        location_description=location_description,
        latitude=latitude,
        longitude=longitude,
        event_time=event_time,
    )
    stored_filename: Optional[str] = None
    if image is not None and image.filename:
        stored_filename = await save_validated_image(
            upload_file=image,
            upload_dir=settings.upload_path,
            max_size_bytes=settings.max_upload_size_bytes,
        )
    item = item_service.create_item(
        db=db,
        owner=current_user,
        report_type=ItemReportType.LOST,
        payload=parsed,
        stored_image_filename=stored_filename,
    )
    await matching_service.run_matching_for_lost_item_auto(
        db=db,
        ai_service=ai_service,
        settings=settings,
        lost_item=item,
    )
    db.refresh(item)
    return item_service.to_item_response(item, settings)


@router.post(
    "/found",
    response_model=ItemResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Report a found item with optional validated image upload",
)
async def create_found_item(
    item_name: str = Form(...),
    description: str = Form(...),
    category: Optional[str] = Form(default=None),
    color: Optional[str] = Form(default=None),
    brand: Optional[str] = Form(default=None),
    identifying_features: Optional[str] = Form(default=None),
    location: Optional[str] = Form(default=None),
    location_category: Optional[str] = Form(default=None),
    location_description: Optional[str] = Form(default=None),
    latitude: Optional[float] = Form(default=None),
    longitude: Optional[float] = Form(default=None),
    event_time: Optional[datetime] = Form(default=None),
    image: Optional[UploadFile] = File(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ai_service: AIAgentService = Depends(get_ai_service),
    settings: Settings = Depends(get_settings),
) -> ItemResponse:
    parsed = _parse_item_form(
        item_name=item_name,
        description=description,
        category=category,
        color=color,
        brand=brand,
        identifying_features=identifying_features,
        private_features=None,
        location=location,
        location_category=location_category,
        location_description=location_description,
        latitude=latitude,
        longitude=longitude,
        event_time=event_time,
    )
    stored_filename: Optional[str] = None
    if image is not None and image.filename:
        stored_filename = await save_validated_image(
            upload_file=image,
            upload_dir=settings.upload_path,
            max_size_bytes=settings.max_upload_size_bytes,
        )
    item = item_service.create_item(
        db=db,
        owner=current_user,
        report_type=ItemReportType.FOUND,
        payload=parsed,
        stored_image_filename=stored_filename,
    )
    await matching_service.run_matching_for_found_item_auto(
        db=db,
        ai_service=ai_service,
        settings=settings,
        found_item=item,
    )
    db.refresh(item)
    return item_service.to_item_response(item, settings)


@router.get(
    "",
    response_model=PaginatedResponse[ItemResponse],
    summary="List authenticated user's own item reports",
)
def list_items(
    report_type: Optional[ItemReportType] = Query(default=None),
    category: Optional[str] = Query(default=None),
    item_status: Optional[ItemStatus] = Query(default=None, alias="status"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> PaginatedResponse[ItemResponse]:
    rows, total = item_service.list_user_items(
        db=db,
        user=current_user,
        report_type=report_type,
        category=category,
        status=item_status,
        page=page,
        page_size=page_size,
    )
    return PaginatedResponse[ItemResponse](
        items=[item_service.to_item_response(r, settings) for r in rows],
        meta=build_pagination_meta(page=page, page_size=page_size, total_items=total),
    )


@router.get(
    "/{item_id}",
    response_model=ItemResponse,
    summary="Get an authorized item report by ID",
)
def get_item(
    item_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ItemResponse:
    item = item_service.get_authorized_item(db=db, item_id=item_id, user=current_user)
    return item_service.to_item_response(item, settings)


@router.get(
    "/{item_id}/image",
    summary="Download an authorized item's uploaded image",
)
def get_item_image(
    item_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    item = item_service.get_authorized_item(db=db, item_id=item_id, user=current_user)
    img_path = resolve_stored_image_path(item.image_path or "", settings.upload_path)
    return FileResponse(
        path=str(img_path),
        headers={
            "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
            "Pragma": "no-cache",
            "Expires": "0",
        },
    )


@router.put(
    "/{item_id}",
    response_model=ItemResponse,
    summary="Update an owned item report",
)
def update_item(
    item_id: int,
    payload: ItemUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ItemResponse:
    item = item_service.update_item(
        db=db, item_id=item_id, user=current_user, payload=payload
    )
    return item_service.to_item_response(item, settings)


@router.delete(
    "/{item_id}",
    summary="Delete an owned item report (or safely close if linked to matches)",
)
def delete_item(
    item_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    msg = item_service.delete_or_close_item(
        db=db, item_id=item_id, user=current_user, settings=settings
    )
    return {"message": msg}


@router.post(
    "/{item_id}/close",
    response_model=ItemResponse,
    summary="Close an item report after recovery or completion",
)
def close_item(
    item_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ItemResponse:
    item = item_service.close_item(db=db, item_id=item_id, user=current_user)
    return item_service.to_item_response(item, settings)
