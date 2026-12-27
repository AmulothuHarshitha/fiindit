"""Idempotent synthetic DEMO DATA seeder for FindIt AI hackathon demonstrations.

All users, items, journeys, and recovery points created by this script are synthetic
demonstration records clearly labelled as DEMO DATA without any real personal information.
"""

import shutil
import sys
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = PROJECT_ROOT / "backend"
for p in (str(BACKEND_DIR), str(PROJECT_ROOT)):
    if p not in sys.path:
        sys.path.insert(0, p)

from sqlalchemy import select

from app.config import get_settings
from app.database import Base, SessionLocal, engine
from app.models.chat import MatchMessage
from app.models.item import Item
from app.models.journey import Journey
from app.models.match import Match
from app.models.recovery_point import RecoveryPoint
from app.models.user import User
from app.schemas.item import ItemCreateParsed, ItemReportType, LocationCategory
from app.schemas.recovery_point import RecoveryPointCreateRequest
from app.services import item_service, recovery_service
from app.utils.security import hash_password
from core.schemas import ItemAttributes, PrivateFeature


def _get_or_create_demo_user(
    db, full_name: str, email: str, password: str, role: str = "user"
) -> User:
    existing = db.scalar(select(User).where(User.email == email.lower()))
    if existing is not None:
        return existing
    user = User(
        full_name=full_name,
        email=email.lower(),
        hashed_password=hash_password(password),
        role=role,
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def _copy_demo_image(src_path: Path, upload_dir: Path) -> str:
    upload_dir.mkdir(parents=True, exist_ok=True)
    ext = src_path.suffix.lower() or ".jpg"
    filename = f"demo_{uuid.uuid4().hex[:12]}{ext}"
    shutil.copy2(src_path, upload_dir / filename)
    return filename


def _sync_demo_recovery_points(db, settings) -> None:
    """Ensure deprecated Guntur demo desk is safely removed/deactivated and keep Vignan & Vijayawada."""
    deprecated_guntur = db.scalar(
        select(RecoveryPoint).where(
            RecoveryPoint.name == "Guntur NTR Bus Stand Helpdesk (DEMO DATA)"
        )
    )
    if deprecated_guntur is not None:
        match_ref = db.scalar(
            select(Match.id).where(
                Match.selected_recovery_point_id == deprecated_guntur.id
            )
        )
        chat_ref = db.scalar(
            select(MatchMessage.id).where(
                MatchMessage.recovery_point_id == deprecated_guntur.id
            )
        )
        if match_ref is None and chat_ref is None:
            db.delete(deprecated_guntur)
        else:
            deprecated_guntur.is_active = False
            db.add(deprecated_guntur)
        db.commit()

    existing_rps = {p.name: p for p in recovery_service.list_active_recovery_points(db)}
    demo_rps = [
        RecoveryPointCreateRequest(
            name="Vignan Campus Security Gate (DEMO DATA)",
            description="Synthetic demonstration campus handover desk at Vignan University Main Gate.",
            location="Vignan University Main Gate Security Office, Vadlamudi",
            latitude=16.2334,
            longitude=80.5509,
            is_active=True,
            is_synthetic_demo=True,
        ),
        RecoveryPointCreateRequest(
            name="Vijayawada PNBS Lost & Found Desk (DEMO DATA)",
            description="Synthetic demonstration regional transit desk at Pandit Nehru Bus Station.",
            location="Pandit Nehru Bus Station (PNBS) Helpdesk, Vijayawada",
            latitude=16.5089,
            longitude=80.6156,
            is_active=True,
            is_synthetic_demo=True,
        ),
    ]
    for rp in demo_rps:
        if rp.name not in existing_rps:
            created_rp = recovery_service.create_recovery_point(db, rp)
            recovery_service.generate_recovery_point_qr(db, created_rp.id, settings)


def main() -> None:
    settings = get_settings()
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()

    try:
        rahul = _get_or_create_demo_user(
            db,
            "Rahul Demo (DEMO DATA)",
            "rahul.demo@findit.example",
            "DemoUser!2026",
        )
        priya = _get_or_create_demo_user(
            db,
            "Priya Demo (DEMO DATA)",
            "priya.demo@findit.example",
            "DemoUser!2026",
        )
        _get_or_create_demo_user(
            db,
            "Demo Admin (DEMO DATA)",
            "admin.demo@findit.example",
            "DemoAdmin!2026",
            role="admin",
        )

        _sync_demo_recovery_points(db, settings)

        # Seed synthetic lost/found pair if not already present for rahul.demo@findit.example
        existing_lost = db.scalar(
            select(Item).where(
                Item.owner_id == rahul.id,
                Item.item_name == "Black Laptop Backpack (DEMO DATA)",
            )
        )
        demo_dir = PROJECT_ROOT / "data" / "sample_demo_items"
        now = datetime.now(timezone.utc)

        if existing_lost is None:
            lost_img = demo_dir / "rahul_black_laptop_bag_red_keychain.jpg"
            stored_lost_img = (
                _copy_demo_image(lost_img, settings.upload_path)
                if lost_img.exists()
                else None
            )
            lost_item = item_service.create_item(
                db=db,
                owner=rahul,
                report_type=ItemReportType.LOST,
                payload=ItemCreateParsed(
                    item_name="Black Laptop Backpack (DEMO DATA)",
                    category="bag",
                    description=(
                        "DEMO DATA: Lost black laptop bag on the college bus. "
                        "It has a red keychain on the front zipper."
                    ),
                    color="black",
                    identifying_features=ItemAttributes(
                        category="bag",
                        colour="black",
                        accessories=["red keychain"],
                    ),
                    private_features=[
                        PrivateFeature(
                            feature_id="pf_demo_keychain",
                            question="What distinctive accessory is attached to the bag?",
                            answer="Red keychain",
                        )
                    ],
                    location="College Bus Stop A",
                    location_category=LocationCategory.BUS,
                    location_description="Approximate bus shelter area near Gate 1",
                    latitude=17.4401,
                    longitude=78.3489,
                    event_time=now - timedelta(hours=1),
                ),
                stored_image_filename=stored_lost_img,
            )
            db.add(
                Journey(
                    user_id=rahul.id,
                    item_id=lost_item.id,
                    journey_name="Campus Bus Commute (DEMO DATA)",
                    start_location="College",
                    destination="Bus Stop B",
                    visited_locations=[
                        {
                            "location": "College",
                            "timestamp": (now - timedelta(hours=1, minutes=30)).isoformat(),
                            "transport_mode": "bus",
                            "possession_confirmed": True,
                        },
                        {
                            "location": "College Bus Stop A",
                            "timestamp": (now - timedelta(hours=1)).isoformat(),
                            "transport_mode": "bus",
                        },
                        {
                            "location": "Bus Stop B",
                            "timestamp": (now - timedelta(minutes=30)).isoformat(),
                            "transport_mode": "bus",
                        },
                    ],
                    approximate_times={},
                    route_details={"is_synthetic_demo": True},
                )
            )
            db.commit()

        existing_found = db.scalar(
            select(Item).where(
                Item.owner_id == priya.id,
                Item.item_name == "Dark Backpack Near Bus Stop (DEMO DATA)",
            )
        )
        if existing_found is None:
            found_img = demo_dir / "priya_found_dark_backpack_angle2.jpg"
            stored_found_img = (
                _copy_demo_image(found_img, settings.upload_path)
                if found_img.exists()
                else None
            )
            item_service.create_item(
                db=db,
                owner=priya,
                report_type=ItemReportType.FOUND,
                payload=ItemCreateParsed(
                    item_name="Dark Backpack Near Bus Stop (DEMO DATA)",
                    category="bag",
                    description="DEMO DATA: Found a dark-coloured backpack near Bus Stop B.",
                    color="dark",
                    identifying_features=ItemAttributes(category="bag", colour="dark"),
                    location="Bus Stop B",
                    location_category=LocationCategory.BUS,
                    latitude=17.4485,
                    longitude=78.3560,
                    event_time=now - timedelta(minutes=30),
                ),
                stored_image_filename=stored_found_img,
            )

        print("Synthetic DEMO DATA seeded cleanly.")
        print("  Demo Owner Account:  rahul.demo@findit.example  / DemoUser!2026")
        print("  Demo Finder Account: priya.demo@findit.example  / DemoUser!2026")
        print("  Demo Admin Account:  admin.demo@findit.example  / DemoAdmin!2026")
    finally:
        db.close()


if __name__ == "__main__":
    main()
