"""Agent 9: Smart Notification Agent (event generation only in Phase 1)."""

import uuid
from datetime import datetime, timezone
from typing import Any, Optional, Set, Tuple

from agents.base_agent import BaseAgent
from core.exceptions import AgentValidationError, FindItError
from core.schemas import (
    NotificationEvent,
    NotificationInput,
    NotificationOutput,
    NotificationType,
    ProcessingStatus,
)


class NotificationAgent(BaseAgent[NotificationInput, NotificationOutput]):
    """Create structured, deduplicated notification events without external delivery."""

    name = "notification"
    description = (
        "Generates structured notification events for potential matches, ownership "
        "verification updates, and recovered-item updates with duplicate suppression."
    )
    input_schema = NotificationInput

    def __init__(self) -> None:
        super().__init__()
        self._sent_keys: Set[Tuple[str, ...]] = set()

    def reset_deduplication(self) -> None:
        self._sent_keys.clear()

    @staticmethod
    def _build_dedup_key(inp: NotificationInput) -> Tuple[str, ...]:
        return (
            inp.notification_type.value,
            inp.recipient_id.strip(),
            (inp.lost_report_id or "").strip(),
            (inp.found_report_id or "").strip(),
            inp.verification_status.value if inp.verification_status else "",
        )

    def _run(self, validated_input: NotificationInput) -> NotificationOutput:
        if not validated_input.recipient_id.strip():
            raise AgentValidationError("recipient_id cannot be empty.")

        dedup_key = self._build_dedup_key(validated_input)
        if dedup_key in self._sent_keys:
            return NotificationOutput(
                status=ProcessingStatus.SUCCESS,
                created=False,
                duplicate_suppressed=True,
                event=None,
                reason="Duplicate notification suppressed for identical event key.",
            )

        greeting = (
            f"Hello {validated_input.recipient_name},"
            if validated_input.recipient_name
            else "Hello,"
        )

        if validated_input.notification_type == NotificationType.POTENTIAL_MATCH:
            score_txt = (
                f"{validated_input.match_score:.2f}"
                if validated_input.match_score is not None
                else "N/A"
            )
            tier_txt = (
                validated_input.candidate_tier.value
                if validated_input.candidate_tier is not None
                else "candidate"
            )
            title = "Potential Match Found for Your Lost Item"
            message = (
                f"{greeting} a found-item report ({validated_input.found_report_id or 'N/A'}) "
                f"was flagged as a {tier_txt} (score {score_txt}) for report "
                f"{validated_input.lost_report_id or 'N/A'}. "
                "Please complete private ownership verification before arranging handover."
            )
            priority = "high" if (validated_input.match_score or 0.0) >= 0.75 else "normal"
        elif validated_input.notification_type == NotificationType.VERIFICATION_UPDATE:
            v_status = (
                validated_input.verification_status.value
                if validated_input.verification_status
                else "updated"
            )
            title = f"Ownership Verification Status: {v_status.title()}"
            message = (
                f"{greeting} ownership verification for report "
                f"{validated_input.lost_report_id or 'N/A'} is now '{v_status}'."
            )
            priority = "high"
        else:
            title = "Item Recovery Status Updated"
            message = (
                f"{greeting} lost-item report {validated_input.lost_report_id or 'N/A'} "
                f"linked to found report {validated_input.found_report_id or 'N/A'} "
                "has been marked recovered."
            )
            priority = "normal"

        if validated_input.explanation_summary:
            message = f"{message}\nSummary: {validated_input.explanation_summary}"

        event = NotificationEvent(
            notification_id=f"notif_{uuid.uuid4().hex[:12]}",
            notification_type=validated_input.notification_type,
            recipient_id=validated_input.recipient_id,
            recipient_name=validated_input.recipient_name,
            lost_report_id=validated_input.lost_report_id,
            found_report_id=validated_input.found_report_id,
            title=title,
            message=message,
            priority=priority,
            metadata={
                "match_score": validated_input.match_score,
                "candidate_tier": validated_input.candidate_tier.value
                if validated_input.candidate_tier
                else None,
                "verification_status": validated_input.verification_status.value
                if validated_input.verification_status
                else None,
                **validated_input.extra_context,
            },
            created_at=datetime.now(timezone.utc),
        )
        self._sent_keys.add(dedup_key)

        return NotificationOutput(
            status=ProcessingStatus.SUCCESS,
            created=True,
            duplicate_suppressed=False,
            event=event,
            reason="Notification event generated (Phase 1 in-memory event; no external dispatch).",
        )

    def _error_output(
        self, raw_input: Any, error: FindItError
    ) -> Optional[NotificationOutput]:
        return NotificationOutput(
            status=ProcessingStatus.FAILED,
            created=False,
            reason=error.message,
            error=self.build_error_response(self.name, error),
        )
