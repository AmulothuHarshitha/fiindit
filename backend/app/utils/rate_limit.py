"""In-memory sliding-window rate limiter for sensitive endpoints."""

import threading
import time
from collections import defaultdict, deque
from typing import Deque, Dict

from fastapi import Request

from app.utils.exceptions import AppHTTPException


class SlidingWindowRateLimiter:
    """Thread-safe sliding window rate limiter and cooldown tracker keyed by scope."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._buckets: Dict[str, Deque[float]] = defaultdict(deque)
        self._failure_counts: Dict[str, int] = defaultdict(int)
        self._cooldowns: Dict[str, float] = {}

    def check(self, key: str, max_requests: int, window_seconds: int) -> None:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            q = self._buckets[key]
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= max_requests:
                retry_after = max(1, int(q[0] + window_seconds - now) + 1)
                raise AppHTTPException(
                    status_code=429,
                    error_code="RATE_LIMIT_EXCEEDED",
                    message="Too many requests. Please try again later.",
                    headers={"Retry-After": str(retry_after)},
                )
            q.append(now)

    def check_cooldown(self, key: str) -> None:
        now = time.monotonic()
        with self._lock:
            until = self._cooldowns.get(key)
            if until is not None and now < until:
                wait_seconds = max(1, int(until - now) + 1)
                raise AppHTTPException(
                    status_code=429,
                    error_code="VERIFICATION_COOLDOWN",
                    message=(
                        f"Too many incorrect attempts. Please wait {wait_seconds} seconds "
                        "before trying again."
                    ),
                    details={"cooldown_seconds": wait_seconds},
                    headers={"Retry-After": str(wait_seconds)},
                )

    def record_failure(
        self, key: str, cooldown_after: int, cooldown_seconds: int
    ) -> int:
        now = time.monotonic()
        with self._lock:
            self._failure_counts[key] += 1
            count = self._failure_counts[key]
            if cooldown_after > 0 and count % cooldown_after == 0 and cooldown_seconds > 0:
                self._cooldowns[key] = now + cooldown_seconds
                return cooldown_seconds
            return 0

    def clear_failures(self, key: str) -> None:
        with self._lock:
            self._failure_counts.pop(key, None)
            self._cooldowns.pop(key, None)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()
            self._failure_counts.clear()
            self._cooldowns.clear()


rate_limiter = SlidingWindowRateLimiter()


def get_client_ip(request: Request, trust_proxy_headers: bool = False) -> str:
    if trust_proxy_headers:
        forwarded = request.headers.get("X-Forwarded-For")
        if forwarded:
            return forwarded.split(",")[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return "unknown"
