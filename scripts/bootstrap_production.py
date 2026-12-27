"""Idempotent production bootstrap CLI for initial Admin user and Recovery Points.

Never hardcodes passwords or sensitive defaults. Credentials are supplied via
environment variables (FINDIT_ADMIN_EMAIL / FINDIT_ADMIN_PASSWORD) or interactive prompt.
"""

import argparse
import getpass
import json
import os
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

PROJECT_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = PROJECT_ROOT / "backend"
for p in (str(BACKEND_DIR), str(PROJECT_ROOT)):
    if p not in sys.path:
        sys.path.insert(0, p)

from sqlalchemy import select

from app.config import Settings, get_settings
from app.database import SessionLocal
from app.models.recovery_point import RecoveryPoint
from app.models.user import User
from app.schemas.recovery_point import RecoveryPointCreateRequest
from app.services import recovery_service
from app.utils.exceptions import AppHTTPException
from app.utils.security import hash_password, validate_password_strength


def ensure_admin_user(
    db,
    *,
    email: str,
    full_name: str,
    password: str,
) -> User:
    """Create the initial admin account (or promote an existing verified user) safely."""
    clean_email = email.strip().lower()
    if not clean_email or "@" not in clean_email:
        raise ValueError("Valid admin email address is required.")
    if len(full_name.strip()) < 2:
        raise ValueError("Admin full name must be at least 2 characters.")
    try:
        validate_password_strength(password)
    except AppHTTPException as exc:
        raise ValueError(exc.message) from exc

    existing = db.scalar(select(User).where(User.email == clean_email))
    if existing is not None:
        if existing.role != "admin":
            existing.role = "admin"
            db.add(existing)
            db.commit()
            db.refresh(existing)
        return existing

    user = User(
        full_name=full_name.strip(),
        email=clean_email,
        hashed_password=hash_password(password),
        role="admin",
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def seed_production_recovery_points(
    db,
    settings: Settings,
    entries: List[Dict[str, Any]],
) -> List[RecoveryPoint]:
    """Create or verify recovery points and generate production QR PNGs."""
    created_or_existing: List[RecoveryPoint] = []
    for entry in entries:
        req = RecoveryPointCreateRequest(
            name=entry["name"],
            description=entry.get("description"),
            location=entry["location"],
            landmark=entry.get("landmark"),
            latitude=float(entry["latitude"]),
            longitude=float(entry["longitude"]),
            is_synthetic_demo=bool(entry.get("is_synthetic_demo", False)),
        )
        existing = db.scalar(select(RecoveryPoint).where(RecoveryPoint.name == req.name))
        if existing is None:
            point = recovery_service.create_recovery_point(db=db, payload=req)
        else:
            point = existing

        # Generate or refresh QR destination using configured FRONTEND_BASE_URL / VITE_PUBLIC_APP_URL
        try:
            recovery_service.generate_recovery_point_qr(
                db=db, point_id=point.id, settings=settings
            )
        except AppHTTPException as exc:
            print(f"[WARN] Skipped QR generation for '{point.name}': {exc.message}")
        created_or_existing.append(point)
    return created_or_existing


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Initialize production Admin account and Recovery Points without hardcoded secrets."
    )
    parser.add_argument(
        "--admin-email",
        default=os.getenv("FINDIT_ADMIN_EMAIL"),
        help="Admin email (or set FINDIT_ADMIN_EMAIL).",
    )
    parser.add_argument(
        "--admin-name",
        default=os.getenv("FINDIT_ADMIN_NAME", "System Administrator"),
        help="Admin display name (or set FINDIT_ADMIN_NAME).",
    )
    parser.add_argument(
        "--recovery-points-json",
        type=str,
        default=None,
        help="Path to JSON array of production recovery point objects.",
    )
    args = parser.parse_args()

    settings = get_settings()
    db = SessionLocal()
    try:
        if args.admin_email:
            password: Optional[str] = os.getenv("FINDIT_ADMIN_PASSWORD")
            if not password:
                password = getpass.getpass("Enter strong password for initial admin: ")
            admin = ensure_admin_user(
                db,
                email=args.admin_email,
                full_name=args.admin_name,
                password=password,
            )
            print(f"[OK] Admin user ready: id={admin.id}, role={admin.role}")

        if args.recovery_points_json:
            rp_path = Path(args.recovery_points_json)
            data = json.loads(rp_path.read_text(encoding="utf-8"))
            if not isinstance(data, list):
                raise ValueError("Recovery points JSON must contain an array of objects.")
            points = seed_production_recovery_points(db, settings, data)
            print(f"[OK] Verified {len(points)} recovery point(s) in database.")

        if not args.admin_email and not args.recovery_points_json:
            parser.print_help()
            return 1
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
