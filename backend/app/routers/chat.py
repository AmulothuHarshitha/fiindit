"""Private Owner-Finder Match Chat and Location Coordination routes."""

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_current_user
from app.models.user import User
from app.schemas.chat import (
    ChatMessageCreateRequest,
    ChatMessageResponse,
    ChatReadReceiptResponse,
    MatchConversationResponse,
    UnreadChatCountResponse,
)
from app.services import chat_service

router = APIRouter(prefix="/chat", tags=["Private Match Chat"])


@router.get(
    "/unread-count",
    response_model=UnreadChatCountResponse,
    summary="Get unread private chat message counts across the authenticated user's matches",
)
def get_unread_chat_count(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UnreadChatCountResponse:
    return chat_service.get_unread_chat_summary(db=db, current_user=current_user)


@router.get(
    "/matches/{match_id}",
    response_model=MatchConversationResponse,
    summary="Retrieve the private Owner-Finder conversation and message history for a match",
)
def get_match_conversation(
    match_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MatchConversationResponse:
    return chat_service.get_match_conversation(
        db=db, match_id=match_id, current_user=current_user
    )


@router.post(
    "/matches/{match_id}/messages",
    response_model=ChatMessageResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Send a private text message or explicitly consented location share in a match chat",
)
def send_match_message(
    match_id: int,
    payload: ChatMessageCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ChatMessageResponse:
    return chat_service.send_chat_message(
        db=db, match_id=match_id, current_user=current_user, payload=payload
    )


@router.patch(
    "/matches/{match_id}/read",
    response_model=ChatReadReceiptResponse,
    summary="Mark all incoming messages in this match conversation as read",
)
def mark_match_chat_read(
    match_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ChatReadReceiptResponse:
    return chat_service.mark_conversation_read(
        db=db, match_id=match_id, current_user=current_user
    )
