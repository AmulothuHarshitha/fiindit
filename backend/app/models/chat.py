"""Private match conversation and message ORM models."""

from datetime import datetime, timezone
from typing import List, Optional
from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class MatchConversation(Base):
    __tablename__ = "match_conversations"
    __table_args__ = (
        UniqueConstraint("match_id", name="uq_match_conversation_match_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    match_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("matches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    owner_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    finder_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow
    )

    match: Mapped["Match"] = relationship(
        "Match", foreign_keys=[match_id], back_populates="conversation"
    )
    messages: Mapped[List["MatchMessage"]] = relationship(
        "MatchMessage",
        back_populates="conversation",
        cascade="all, delete-orphan",
        order_by="MatchMessage.id",
    )


class MatchMessage(Base):
    __tablename__ = "match_messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    conversation_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("match_conversations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    match_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("matches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    sender_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    sender_role: Mapped[str] = mapped_column(String(20), nullable=False)
    message_type: Mapped[str] = mapped_column(String(30), nullable=False, default="text")
    content: Mapped[str] = mapped_column(Text, nullable=False)
    shared_latitude: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    shared_longitude: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    shared_location_label: Mapped[Optional[str]] = mapped_column(
        String(255), nullable=True
    )
    location_source: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    location_consent_granted: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    recovery_point_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("recovery_points.id", ondelete="SET NULL"), nullable=True
    )
    is_read: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)
    read_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, index=True
    )

    conversation: Mapped["MatchConversation"] = relationship(
        "MatchConversation", back_populates="messages"
    )
    sender: Mapped["User"] = relationship("User", foreign_keys=[sender_id])
    recovery_point: Mapped[Optional["RecoveryPoint"]] = relationship(
        "RecoveryPoint", foreign_keys=[recovery_point_id]
    )
