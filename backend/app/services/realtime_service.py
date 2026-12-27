"""Thread-safe per-user Server-Sent Events (SSE) broker for real-time handover & notification sync."""

import asyncio
from contextlib import contextmanager
from datetime import datetime, timezone
import threading
import uuid
from typing import Any, Dict, Iterable, List, Optional, Set, Tuple


class RealtimeBroker:
    """In-memory per-user event hub linking sync service commits to async SSE streams.

    Security notes:
    - Events are routed strictly to explicit authorized recipient ``user_id`` sets.
    - Payloads carry only minimal sync metadata (``type``, ``event_id``, ``match_id``,
      ``updated_at``) and never include private verification secrets, phone numbers, or emails.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._subscribers: Dict[int, Set[Tuple[asyncio.AbstractEventLoop, asyncio.Queue]]] = {}

    @contextmanager
    def subscribe(self, user_id: int, max_queue_size: int = 100):
        loop = asyncio.get_running_loop()
        queue: asyncio.Queue = asyncio.Queue(maxsize=max_queue_size)
        entry = (loop, queue)
        with self._lock:
            self._subscribers.setdefault(user_id, set()).add(entry)
        try:
            yield queue
        finally:
            with self._lock:
                user_subs = self._subscribers.get(user_id)
                if user_subs is not None:
                    user_subs.discard(entry)
                    if not user_subs:
                        self._subscribers.pop(user_id, None)

    @staticmethod
    def _enqueue_nowait(queue: asyncio.Queue, event: Dict[str, Any]) -> None:
        if queue.full():
            try:
                queue.get_nowait()
            except asyncio.QueueEmpty:
                pass
        try:
            queue.put_nowait(event)
        except asyncio.QueueFull:
            pass

    def publish_to_user(
        self,
        user_id: int,
        event_type: str,
        payload: Optional[Dict[str, Any]] = None,
        event_id: Optional[str] = None,
    ) -> str:
        eid = event_id or uuid.uuid4().hex
        event: Dict[str, Any] = {
            "type": event_type,
            "event_id": eid,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        if payload:
            event.update(payload)

        with self._lock:
            targets: List[Tuple[asyncio.AbstractEventLoop, asyncio.Queue]] = list(
                self._subscribers.get(user_id, ())
            )

        for loop, queue in targets:
            try:
                if not loop.is_closed():
                    loop.call_soon_threadsafe(self._enqueue_nowait, queue, event)
            except RuntimeError:
                # Loop may already be shutting down
                pass
        return eid

    def publish_handover_update(
        self,
        match_id: int,
        participant_user_ids: Iterable[int],
        action: str = "updated",
        event_id: Optional[str] = None,
    ) -> str:
        eid = event_id or f"handover:{match_id}:{action}:{uuid.uuid4().hex[:12]}"
        seen = set()
        for uid in participant_user_ids:
            if uid is None or uid in seen:
                continue
            seen.add(uid)
            self.publish_to_user(
                user_id=uid,
                event_type="handover_updated",
                payload={"match_id": match_id, "action": action},
                event_id=eid,
            )
        return eid

    def publish_chat_message_update(
        self,
        match_id: int,
        participant_user_ids: Iterable[int],
        action: str = "message_sent",
        event_id: Optional[str] = None,
    ) -> str:
        eid = event_id or f"chat:{match_id}:{action}:{uuid.uuid4().hex[:12]}"
        seen = set()
        for uid in participant_user_ids:
            if uid is None or uid in seen:
                continue
            seen.add(uid)
            self.publish_to_user(
                user_id=uid,
                event_type="chat_updated",
                payload={"match_id": match_id, "action": action},
                event_id=eid,
            )
        return eid

    def publish_notification_update(
        self,
        user_id: int,
        notification_type: Optional[str] = None,
        match_id: Optional[int] = None,
        action: str = "updated",
        event_id: Optional[str] = None,
    ) -> str:
        eid = event_id or f"notif:{user_id}:{action}:{uuid.uuid4().hex[:12]}"
        payload: Dict[str, Any] = {"action": action}
        if notification_type:
            payload["notification_type"] = notification_type
        if match_id is not None:
            payload["match_id"] = match_id
        return self.publish_to_user(
            user_id=user_id,
            event_type="notifications_updated",
            payload=payload,
            event_id=eid,
        )

    def clear(self) -> None:
        with self._lock:
            self._subscribers.clear()


realtime_broker = RealtimeBroker()
