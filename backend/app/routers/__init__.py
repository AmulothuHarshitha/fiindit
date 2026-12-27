"""FastAPI router package exports."""

from app.routers import (
    admin,
    auth,
    chat,
    items,
    journeys,
    matching,
    notifications,
    realtime,
    recovery_points,
    users,
    verification,
)

__all__ = [
    "admin",
    "auth",
    "chat",
    "items",
    "journeys",
    "matching",
    "notifications",
    "realtime",
    "recovery_points",
    "users",
    "verification",
]
