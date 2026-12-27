# FindIt AI – Phase 2 Database Schema

Database engine: **SQLite** (development) via SQLAlchemy 2.x ORM and **Alembic** migrations (`backend/migrations/versions/0001_initial_schema.py`).

## Tables

1. **`users`**
   - `id` (PK), `full_name`, `email` (unique, indexed), `hashed_password` (Argon2), `phone_number`, `role` (`user` | `admin`, indexed), `is_active`, `created_at`, `updated_at`.
2. **`revoked_tokens`**
   - `id` (PK), `jti` (unique, indexed), `expires_at`, `revoked_at` — supports stateful JWT logout revocation.
3. **`items`**
   - `id` (PK), `owner_id` (FK `users.id` ON DELETE CASCADE), `report_type` (`lost` | `found`), `item_name`, `category`, `description`, `color`, `brand`, `identifying_features` (JSON), `private_challenge_records` (JSON; salted PBKDF2 hashes only, never exposed), `image_path` (single image filename in Phase 2), `location`, `latitude`, `longitude`, `reported_at`, `event_time`, `status` (`active` | `matched` | `returned` | `closed`), `created_at`, `updated_at`.
   - Limitation: Phase 2 stores one uploaded image per item report (`image_path`).
4. **`journeys`**
   - `id` (PK), `user_id` (FK `users.id` CASCADE), `item_id` (FK `items.id` CASCADE), `journey_name`, `start_location`, `destination`, `visited_locations` (JSON list of `JourneyEvent`), `approximate_times` (JSON), `route_details` (JSON), `created_at`.
5. **`matches`**
   - `id` (PK), `lost_item_id` (FK `items.id` CASCADE), `found_item_id` (FK `items.id` CASCADE), `overall_score`, `image_score` (nullable), `semantic_score` (nullable), `attribute_score` (nullable), `journey_score` (nullable), `location_time_score` (nullable), `evidence_coverage`, `explanation`, `status` (`suggested` | `under_review` | `verified` | `rejected`), `created_at`.
   - Unique constraint `uq_lost_found_pair(lost_item_id, found_item_id)`.
6. **`verifications`**
   - `id` (PK), `match_id` (FK `matches.id` CASCADE), `owner_id` (FK `users.id` CASCADE), `session_id` (unique), `verification_question` (JSON), `hashed_answer` (JSON of per-question salt + PBKDF2 hash), `attempts`, `max_attempts`, `expires_at`, `verified_at`, `status`, `created_at`.
7. **`notifications`**
   - `id` (PK), `user_id` (FK `users.id` CASCADE), `title`, `message`, `notification_type`, `related_item_id` (FK `items.id` SET NULL), `related_match_id` (FK `matches.id` SET NULL), `is_read`, `created_at`.
8. **`recovery_points`**
   - `id` (PK), `name` (unique), `description`, `location`, `latitude`, `longitude`, `qr_code_path`, `is_active`, `is_synthetic_demo`, `created_at`.
