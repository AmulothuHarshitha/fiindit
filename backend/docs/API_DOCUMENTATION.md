# FindIt AI – Phase 2 API Documentation

Interactive documentation is served automatically by FastAPI:
- **Swagger UI:** `/docs`
- **ReDoc:** `/redoc`
- **Health Check:** `GET /health`

All versioned endpoints live under `API_V1_PREFIX` (`/api/v1`). Protected routes require `Authorization: Bearer <access_token>`.

## 1. Health & Auth
- `GET /health` – Reports API status, SQLite connectivity, AI agent initialization, and CLIP/MiniLM availability.
- `POST /api/v1/auth/register` – Register a user (`201 Created`, `409` duplicate email, `422` weak password).
- `POST /api/v1/auth/login` – Authenticate and receive JWT (`401` invalid credentials, `429` rate-limited).
- `GET /api/v1/auth/me` – Current authenticated user profile.
- `POST /api/v1/auth/logout` – Revokes current JWT `jti` in `revoked_tokens`.

## 2. Users
- `GET /api/v1/users/me` – View own profile.
- `PUT /api/v1/users/me` – Update `full_name` and `phone_number`.

## 3. Lost & Found Items
- `POST /api/v1/items/lost` (`multipart/form-data`) – Create lost report with optional `image` (`JPEG`/`PNG`/`WebP`, max `5 MB`), JSON `identifying_features`, and optional JSON `private_features` (immediately salted-hashed).
- `POST /api/v1/items/found` (`multipart/form-data`) – Create found report with optional `image`.
- `GET /api/v1/items` – Paginated list of caller's own reports (`report_type`, `category`, `status`, `page`, `page_size`).
- `GET /api/v1/items/{item_id}` – View owned item (or admin).
- `GET /api/v1/items/{item_id}/image` – Authorized image download (owner or admin only).
- `PUT /api/v1/items/{item_id}` – Update owned item.
- `DELETE /api/v1/items/{item_id}` – Delete owned item, or safely set `status=closed` if linked to match/recovery records.
- `POST /api/v1/items/{item_id}/close` – Mark item closed and persist status notification.

## 4. AI Matching & Adaptive Search
- `POST /api/v1/matching/search/{lost_item_id}` – Runs Phase 1 `OrchestratorAgent` against active found reports, persists ranked `Match` scores and explanations, creates `potential_match` notifications, and returns `503 AI_MODEL_UNAVAILABLE` if CLIP/MiniLM weights are missing.
- `POST /api/v1/matching/expand-search/{lost_item_id}` – Runs Phase 1 `AdaptiveSearchAgent` across database reports and supplied synthetic routes.

## 5. Journeys
- `POST /api/v1/journeys` – Attach a journey timeline to an owned lost item.
- `GET /api/v1/journeys/{journey_id}` – Retrieve authorized journey.
- `PUT /api/v1/journeys/{journey_id}` – Update owned journey.
- `POST /api/v1/journeys/{journey_id}/analyze` – Run Phase 1 `JourneyReconstructionAgent`.

## 6. Ownership Verification
- `POST /api/v1/verification/{match_id}/start` – Lost item owner starts private verification challenge.
- `POST /api/v1/verification/{match_id}/answer` – Submit answers (rate-limited, attempt-limited, expiry-checked).
- `GET /api/v1/verification/{match_id}/status` – Authorized party checks status (questions omitted for finder; private answers/hashes never exposed).

## 7. Notifications
- `GET /api/v1/notifications` – List caller's notifications + `unread_count`.
- `GET /api/v1/notifications/unread-count` – Return unread count.
- `PATCH /api/v1/notifications/{notification_id}/read` – Mark one read.
- `PATCH /api/v1/notifications/read-all` – Mark all read.

## 8. Recovery Points & QR Codes
- `GET /api/v1/recovery-points` – List active demonstration recovery points.
- `GET /api/v1/recovery-points/{point_id}` – View recovery point details.
- `POST /api/v1/recovery-points` – Admin-only creation.
- `POST /api/v1/recovery-points/{point_id}/generate-qr` – Admin-only non-PII QR code PNG generation.

## 9. Admin
- `GET /api/v1/admin/dashboard` – Platform counts (users, lost/found, matches, verified recoveries, active reports).
- `GET /api/v1/admin/items` – Paginated all items.
- `GET /api/v1/admin/users` – Paginated safe user list (no password hashes).
- `PATCH /api/v1/admin/items/{item_id}/status` – Moderate/update item status.
