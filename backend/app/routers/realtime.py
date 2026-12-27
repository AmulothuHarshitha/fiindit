"""Authenticated Server-Sent Events (SSE) endpoint for real-time match handover & notifications sync."""

import asyncio
from datetime import datetime, timezone
import json
import uuid
from typing import AsyncGenerator, Optional
from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import StreamingResponse

from app.dependencies import get_current_user
from app.models.user import User
from app.services.realtime_service import realtime_broker

router = APIRouter(prefix="/realtime", tags=["Realtime"])


def _format_sse(event_type: str, event_id: str, data: dict) -> str:
    return f"id: {event_id}\nevent: {event_type}\ndata: {json.dumps(data)}\n\n"


@router.get(
    "/events",
    summary="Stream real-time handover and notification updates for the authenticated user (SSE)",
)
async def stream_realtime_events(
    request: Request,
    max_events: Optional[int] = Query(default=None, ge=1, le=50),
    keepalive_seconds: float = Query(default=20.0, ge=1.0, le=60.0),
    current_user: User = Depends(get_current_user),
) -> StreamingResponse:
    """Push user-scoped SSE events whenever matches, handover state, or notifications change."""

    async def event_generator() -> AsyncGenerator[str, None]:
        sent_count = 0
        with realtime_broker.subscribe(current_user.id) as queue:
            conn_id = uuid.uuid4().hex
            yield _format_sse(
                "connected",
                conn_id,
                {
                    "type": "connected",
                    "event_id": conn_id,
                    "user_id": current_user.id,
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                },
            )
            sent_count += 1
            if max_events is not None and sent_count >= max_events:
                return

            while True:
                if await request.is_disconnected():
                    break
                try:
                    event = await asyncio.wait_for(
                        queue.get(), timeout=keepalive_seconds
                    )
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
                    continue

                yield _format_sse(
                    event_type=str(event.get("type", "message")),
                    event_id=str(event.get("event_id", uuid.uuid4().hex)),
                    data=event,
                )
                sent_count += 1
                if max_events is not None and sent_count >= max_events:
                    break

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
