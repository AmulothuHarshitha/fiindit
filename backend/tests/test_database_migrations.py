"""Database schema, relationships, cascade, and Alembic migration tests."""

import sqlite3
from pathlib import Path
from alembic import command
from alembic.config import Config
from sqlalchemy import inspect

from app.models import Item, Journey, Match, Notification, RecoveryPoint, User, Verification
from app.utils.security import hash_password


def test_alembic_upgrade_and_downgrade(tmp_path: Path) -> None:
    db_path = tmp_path / "alembic_test.db"
    alembic_ini = Path(__file__).resolve().parents[1] / "alembic.ini"
    cfg = Config(str(alembic_ini))
    cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path}")

    command.upgrade(cfg, "head")
    con = sqlite3.connect(str(db_path))
    tables = {
        row[0]
        for row in con.execute(
            "SELECT name FROM sqlite_master WHERE type='table'"
        ).fetchall()
    }
    item_cols = {
        row[1] for row in con.execute("PRAGMA table_info(items)").fetchall()
    }
    match_cols = {
        row[1] for row in con.execute("PRAGMA table_info(matches)").fetchall()
    }
    notif_cols = {
        row[1] for row in con.execute("PRAGMA table_info(notifications)").fetchall()
    }
    rp_cols = {
        row[1] for row in con.execute("PRAGMA table_info(recovery_points)").fetchall()
    }
    con.close()
    assert "location_category" in item_cols
    assert "location_description" in item_cols
    assert "selected_recovery_point_id" in match_cols
    assert "owner_recovery_agreed" in match_cols
    assert "finder_recovery_agreed" in match_cols
    assert "owner_handover_confirmed" in match_cols
    assert "finder_handover_confirmed" in match_cols
    assert "scheduled_handover_at" in match_cols
    assert "owner_schedule_agreed" in match_cols
    assert "extra_data" in notif_cols
    assert "event_key" in notif_cols
    assert "landmark" in rp_cols

    expected = {
        "users",
        "revoked_tokens",
        "items",
        "journeys",
        "matches",
        "match_conversations",
        "match_messages",
        "verifications",
        "verification_admin_reviews",
        "notifications",
        "recovery_points",
        "alembic_version",
    }
    assert expected.issubset(tables)

    command.downgrade(cfg, "base")
    con = sqlite3.connect(str(db_path))
    remaining = {
        row[0]
        for row in con.execute(
            "SELECT name FROM sqlite_master WHERE type='table'"
        ).fetchall()
    }
    con.close()
    assert "users" not in remaining
    assert "items" not in remaining

    command.upgrade(cfg, "head")


def test_orm_relationships_and_cascade(db_session) -> None:
    inspector = inspect(db_session.bind)
    assert "items" in inspector.get_table_names()

    user = User(
        full_name="Test Owner",
        email="owner@test.local",
        hashed_password=hash_password("Pass12345"),
        role="user",
    )
    db_session.add(user)
    db_session.flush()

    item = Item(
        owner_id=user.id,
        report_type="lost",
        item_name="Laptop Bag",
        category="bag",
        description="Black laptop bag",
    )
    db_session.add(item)
    db_session.flush()

    journey = Journey(
        user_id=user.id,
        item_id=item.id,
        journey_name="Morning Bus",
        start_location="College",
        destination="Station",
        visited_locations=[{"location": "College"}],
    )
    db_session.add(journey)
    db_session.commit()

    assert len(user.items) == 1
    assert len(item.journeys) == 1

    db_session.delete(user)
    db_session.commit()
    assert db_session.get(Item, item.id) is None
    assert db_session.get(Journey, journey.id) is None
