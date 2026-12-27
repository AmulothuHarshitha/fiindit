"""Tests for Agent 9: NotificationAgent."""

from agents.notification_agent import NotificationAgent
from core.schemas import (
    CandidateTier,
    NotificationType,
    ProcessingStatus,
    VerificationStatus,
)


def test_notification_types_and_duplicate_suppression() -> None:
    agent = NotificationAgent()

    first = agent.execute(
        {
            "notification_type": NotificationType.POTENTIAL_MATCH,
            "recipient_id": "user_rahul",
            "recipient_name": "Rahul",
            "lost_report_id": "LOST_1",
            "found_report_id": "FOUND_1",
            "match_score": 0.84,
            "candidate_tier": CandidateTier.STRONG_CANDIDATE,
        }
    )
    assert first.status == ProcessingStatus.SUCCESS
    assert first.created is True
    assert first.duplicate_suppressed is False
    assert first.event is not None
    assert "FOUND_1" in first.event.message

    dup = agent.execute(
        {
            "notification_type": NotificationType.POTENTIAL_MATCH,
            "recipient_id": "user_rahul",
            "recipient_name": "Rahul",
            "lost_report_id": "LOST_1",
            "found_report_id": "FOUND_1",
            "match_score": 0.84,
            "candidate_tier": CandidateTier.STRONG_CANDIDATE,
        }
    )
    assert dup.status == ProcessingStatus.SUCCESS
    assert dup.created is False
    assert dup.duplicate_suppressed is True

    ver_upd = agent.execute(
        {
            "notification_type": NotificationType.VERIFICATION_UPDATE,
            "recipient_id": "user_rahul",
            "lost_report_id": "LOST_1",
            "verification_status": VerificationStatus.VERIFIED,
        }
    )
    assert ver_upd.created is True
    assert ver_upd.event is not None
    assert "verified" in ver_upd.event.message.lower()

    rec_upd = agent.execute(
        {
            "notification_type": NotificationType.RECOVERED_UPDATE,
            "recipient_id": "user_rahul",
            "lost_report_id": "LOST_1",
            "found_report_id": "FOUND_1",
        }
    )
    assert rec_upd.created is True
    assert rec_upd.event is not None
    assert "recovered" in rec_upd.event.message.lower()


def test_empty_recipient_fails_validation() -> None:
    agent = NotificationAgent()
    res = agent.execute(
        {
            "notification_type": NotificationType.POTENTIAL_MATCH,
            "recipient_id": "   ",
        }
    )
    assert res.status == ProcessingStatus.FAILED
    assert res.created is False
