"""Match ORM model."""

from datetime import datetime, timezone
from typing import List, Optional
from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Match(Base):
    __tablename__ = "matches"
    __table_args__ = (
        UniqueConstraint("lost_item_id", "found_item_id", name="uq_lost_found_pair"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    lost_item_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    found_item_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    overall_score: Mapped[float] = mapped_column(Float, nullable=False, index=True)
    image_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    semantic_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    attribute_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    journey_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    location_time_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    evidence_coverage: Mapped[float] = mapped_column(Float, nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="suggested", index=True
    )
    selected_recovery_point_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("recovery_points.id", ondelete="SET NULL"), nullable=True, index=True
    )
    recovery_proposed_by_user_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    owner_recovery_agreed: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    finder_recovery_agreed: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    custom_handover_name: Mapped[Optional[str]] = mapped_column(
        String(150), nullable=True
    )
    custom_handover_address: Mapped[Optional[str]] = mapped_column(
        String(255), nullable=True
    )
    custom_handover_landmark: Mapped[Optional[str]] = mapped_column(
        String(255), nullable=True
    )
    custom_handover_latitude: Mapped[Optional[float]] = mapped_column(
        Float, nullable=True
    )
    custom_handover_longitude: Mapped[Optional[float]] = mapped_column(
        Float, nullable=True
    )
    custom_handover_status: Mapped[Optional[str]] = mapped_column(
        String(30), nullable=True
    )
    custom_handover_rejected_by_user_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    custom_handover_rejection_reason: Mapped[Optional[str]] = mapped_column(
        String(500), nullable=True
    )
    owner_handover_confirmed: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    finder_handover_confirmed: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    owner_handover_confirmed_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    finder_handover_confirmed_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    scheduled_handover_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    schedule_proposed_by_user_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    owner_schedule_agreed: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    finder_schedule_agreed: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow
    )

    lost_item: Mapped["Item"] = relationship(
        "Item", foreign_keys=[lost_item_id], back_populates="lost_matches"
    )
    found_item: Mapped["Item"] = relationship(
        "Item", foreign_keys=[found_item_id], back_populates="found_matches"
    )
    selected_recovery_point: Mapped[Optional["RecoveryPoint"]] = relationship(
        "RecoveryPoint", foreign_keys=[selected_recovery_point_id]
    )
    verifications: Mapped[List["Verification"]] = relationship(
        "Verification", back_populates="match", cascade="all, delete-orphan"
    )
    conversation: Mapped[Optional["MatchConversation"]] = relationship(
        "MatchConversation",
        back_populates="match",
        uselist=False,
        cascade="all, delete-orphan",
    )
