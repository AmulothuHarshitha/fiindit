# FindIt AI – Phase 3 Frontend Integration Specification

## 1. Inspected Backend Summary

Inspection of `backend/app/main.py`, `backend/app/routers/*`, `backend/app/schemas/*`, and OpenAPI (`FindIt AI v2.0.0`) confirmed **31 paths** (plus `/docs` and `/redoc`) under `API_V1_PREFIX=/api/v1` and `/health`.

### Available Endpoints & Auth Requirements

| Domain | Method & Path | Auth / Role | Request Contract | Response Contract |
|---|---|---|---|---|
| Health | `GET /health` | Public | — | `HealthResponse` (`status`, `database`, `ai_agents_initialized`, `models_available`, `model_loading_mode`) |
| Auth | `POST /api/v1/auth/register` | Public | `RegisterRequest` (`full_name`, `email`, `password`, `phone_number?`) | `UserResponse` (`201`) |
| Auth | `POST /api/v1/auth/login` | Public (rate-limited) | `LoginRequest` (`email`, `password`) | `TokenResponse` (`access_token`, `token_type`, `expires_at`, `expires_in_seconds`, `user`) |
| Auth | `GET /api/v1/auth/me` | Bearer JWT | — | `UserResponse` |
| Auth | `POST /api/v1/auth/logout` | Bearer JWT | — | `LogoutResponse` (`message`) |
| Users | `GET /api/v1/users/me` | Bearer JWT | — | `UserResponse` |
| Users | `PUT /api/v1/users/me` | Bearer JWT | `UserUpdateRequest` (`full_name?`, `phone_number?`) | `UserResponse` |
| Items | `POST /api/v1/items/lost` | Bearer JWT | `multipart/form-data` (`item_name`, `description`, `category?`, `color?`, `brand?`, `identifying_features?` JSON, `private_features?` JSON, `location?`, `latitude?`, `longitude?`, `event_time?`, `image?`) | `ItemResponse` (`201`) |
| Items | `POST /api/v1/items/found` | Bearer JWT | `multipart/form-data` (same except no `private_features`) | `ItemResponse` (`201`) |
| Items | `GET /api/v1/items` | Bearer JWT | Query: `report_type?`, `category?`, `status?`, `page`, `page_size` | `PaginatedResponse<ItemResponse>` |
| Items | `GET /api/v1/items/{item_id}` | Owner / Admin | — | `ItemResponse` |
| Items | `GET /api/v1/items/{item_id}/image` | Owner / Admin | — | Binary image stream (`JPEG`/`PNG`/`WebP`) |
| Items | `PUT /api/v1/items/{item_id}` | Owner | `ItemUpdateRequest` | `ItemResponse` |
| Items | `DELETE /api/v1/items/{item_id}` | Owner / Admin | — | `{ message }` |
| Items | `POST /api/v1/items/{item_id}/close` | Owner / Admin | — | `ItemResponse` |
| Matching | `POST /api/v1/matching/search/{lost_item_id}` | Lost Owner / Admin | — | `MatchSearchResponse` (`lost_item_id`, `matches[]`, `warnings[]`, `message`, `ownership_note`) |
| Matching | `POST /api/v1/matching/expand-search/{lost_item_id}` | Lost Owner / Admin | `ExpandSearchRequest` | `ExpandSearchResponse` |
| Journeys | `POST /api/v1/journeys` | Bearer JWT (lost item owner) | `JourneyCreateRequest` | `JourneyResponse` (`201`) |
| Journeys | `GET /api/v1/journeys/{journey_id}` | Owner / Admin | — | `JourneyResponse` |
| Journeys | `PUT /api/v1/journeys/{journey_id}` | Owner | `JourneyUpdateRequest` | `JourneyResponse` |
| Journeys | `POST /api/v1/journeys/{journey_id}/analyze` | Owner / Admin | `JourneyAnalyzeRequest` (`routes[]`) | `JourneyAnalysisResponse` |
| Verification | `POST /api/v1/verification/{match_id}/start` | Lost Owner | `VerificationStartRequest` | `VerificationResponse` |
| Verification | `POST /api/v1/verification/{match_id}/answer` | Lost Owner (rate-limited) | `VerificationAnswerRequest` (`submitted_answers`) | `VerificationResponse` |
| Verification | `GET /api/v1/verification/{match_id}/status` | Lost Owner / Finder / Admin | — | `VerificationResponse` (`questions=[]` for finder) |
| Notifications | `GET /api/v1/notifications` | Bearer JWT | Query: `limit`, `offset` | `NotificationListResponse` (`items[]`, `unread_count`) |
| Notifications | `GET /api/v1/notifications/unread-count` | Bearer JWT | — | `UnreadCountResponse` (`unread_count`) |
| Notifications | `PATCH /api/v1/notifications/{id}/read` | Owner | — | `NotificationResponse` |
| Notifications | `PATCH /api/v1/notifications/read-all` | Bearer JWT | — | `{ marked_read }` |
| Recovery | `GET /api/v1/recovery-points` | Bearer JWT | — | `RecoveryPointResponse[]` |
| Recovery | `GET /api/v1/recovery-points/{point_id}` | Bearer JWT | — | `RecoveryPointResponse` |
| Recovery | `POST /api/v1/recovery-points` | Admin | `RecoveryPointCreateRequest` | `RecoveryPointResponse` (`201`) |
| Recovery | `POST /api/v1/recovery-points/{id}/generate-qr` | Admin | — | `QRCodeGenerateResponse` (`recovery_point_id`, `qr_payload`, `qr_code_path`, `message`) |
| Admin | `GET /api/v1/admin/dashboard` | Admin | — | `AdminDashboardResponse` |
| Admin | `GET /api/v1/admin/items` | Admin | Query: `page`, `page_size` | `PaginatedResponse<ItemResponse>` |
| Admin | `GET /api/v1/admin/users` | Admin | Query: `page`, `page_size` | `PaginatedResponse<UserResponse>` |
| Admin | `PATCH /api/v1/admin/items/{item_id}/status` | Admin | `AdminItemStatusUpdate` | `ItemResponse` |

---

## 2. Authentication Flow & Security Trade-Offs

- **Bearer JWT Token Handling:** Phase 2 issues signed HS256 Bearer tokens (`POST /api/v1/auth/login`) and revokes them server-side on `POST /api/v1/auth/logout` (`revoked_tokens` table). It does **not** set `HttpOnly` cookies.
- **Frontend Strategy:** Store the JWT in `sessionStorage` (scoped to the browser tab and cleared when the tab closes, avoiding persistent `localStorage` exposure across sessions) and attach `Authorization: Bearer <token>` via Axios request interceptors.
- **Documented Limitation:** Because Bearer tokens stored in browser storage are readable by JavaScript in the same origin, production deployments should migrate to `HttpOnly; Secure; SameSite=Lax` cookies or a BFF layer.
- **401 Handling:** Response interceptor clears session state on `401` (`TOKEN_EXPIRED`, `TOKEN_REVOKED`, `INVALID_TOKEN`) and redirects to `/login`.
- **Authenticated Image Fetching:** Because `GET /api/v1/items/{item_id}/image` enforces Bearer authorization, the frontend fetches image binaries with Axios (`responseType: "blob"`) and renders `URL.createObjectURL(blob)` with cleanup on unmount.

---

## 3. AI Model Availability & Backend Capability Notes

1. **Lazy AI Models (`503 AI_MODEL_UNAVAILABLE`):** Phase 2 configures `AI_MODEL_LOADING=lazy` and `AI_ALLOW_DOWNLOAD=false`. When `torch`/`transformers`/`sentence-transformers` or local weights are absent, `/health` reports `models_available: { clip: false, semantic: false }` and `POST /api/v1/matching/search/{lost_item_id}` returns HTTP `503`. The frontend surfaces this exact setup notice clearly without fabricating scores.
2. **Backend Capabilities Not Exposed (Honest Frontend Behavior):**
   - **No Forgot-Password / Cookie-Auth Endpoints:** Login screen omits fake forgot-password or persistent cookie toggles.
   - **No Public Cross-User Found-Item Browsing or Found-Item Photo Access:** `GET /items` lists only the caller's own reports, and `GET /items/{found_item_id}` / `/image` returns `403` to non-owners. Therefore, `SearchItemsPage` runs `POST /api/v1/matching/search/{lost_item_id}` for the user's lost items, and `MatchDetailsPage` displays the lost item's photo, all 5 AI signal scores, missing signals, conflicts, and explanation returned by the orchestrator while honestly noting that the finder's report details/photo remain privacy-protected by the backend.
   - **No Standalone Multilingual Endpoint:** `MultilingualAgent` runs inside `OrchestratorAgent` during matching; English/Telugu/Hindi descriptions and optional browser `SpeechRecognition` transcripts are submitted directly via `/items/lost` and `/items/found`, with browser speech clearly labelled client-side.
   - **No `GET /api/v1/journeys` List-All Endpoint:** `JourneyPage` persists known `(item_id -> journey_id)` IDs locally for convenience while always fetching, updating, and analyzing truth from `GET/PUT/POST /api/v1/journeys/{id}`.
   - **No QR Image Stream Endpoint or Admin Matches/Verifications List:** Recovery points display `qr_payload` (with client-rendered SVG QR preview when `qr_payload` exists) and `qr_code_path`; Admin Dashboard displays the exact metrics/tables backed by `/admin/dashboard`, `/admin/items`, `/admin/users`, and `/recovery-points`.

---

## 4. Frontend-to-Backend Integration Plan

1. Initialize React + Vite + TypeScript + Tailwind CSS + React Router + Lucide React + Axios + React Hook Form + Zod + Recharts + `qrcode.react` (optional SVG render of backend `qr_payload`) + Vitest + React Testing Library inside `frontend/`.
2. Configure `VITE_API_BASE_URL=http://127.0.0.1:8000` in `frontend/.env.example`.
3. Build centralized `api.ts` + typed service modules matching `backend/app/schemas/*`.
4. Implement responsive `AppLayout` (sidebar on desktop, drawer on mobile) + public `LandingPage` + auth screens + protected routes + role-guarded `AdminDashboardPage`.
5. Implement all feature pages with loading, success, error, empty states, confirmation dialogs, and zero fake data.
6. Verify frontend tests (`vitest`), production Vite build (`npm.cmd run build`), live backend integration (Rahul & Priya workflow), and existing Phase 1 + Phase 2 pytest suites.
