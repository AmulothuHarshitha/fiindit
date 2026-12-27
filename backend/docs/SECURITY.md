# FindIt AI – Phase 2 Security Design

1. **Password Hashing:** `argon2-cffi` (`PasswordHasher`) with password complexity validation (minimum 8 chars, uppercase, lowercase, digit). Plaintext passwords are never stored or returned.
2. **JWT Authentication & Logout:** Signed HS256 JWTs (`PyJWT`) with `sub`, `role`, `jti`, `iat`, `exp`. `JWT_SECRET_KEY` is read from environment variables (never hardcoded; production mode rejects placeholder or short `<32`-char secrets). `POST /api/v1/auth/logout` records `jti` in `revoked_tokens` so logged-out tokens are rejected immediately.
3. **Role-Based Access Control (RBAC) & Ownership Isolation:**
   - Users can only view/modify/delete their own items, journeys, and notifications, and only the lost-item owner can run matching or start/answer ownership verification.
   - Admin routes (`/api/v1/admin/*` and `POST /api/v1/recovery-points*`) enforce `role == "admin"`.
4. **Private Ownership Verification Protection:**
   - `private_features` submitted on lost items or `/verification/{match_id}/start` are immediately hashed with 16-byte random salts and 120,000 PBKDF2-HMAC-SHA256 iterations via Phase 1's `OwnershipVerificationAgent`.
   - `hashed_answer` and `private_challenge_records` are never serialized in API responses. Finders querying `/verification/{match_id}/status` receive status/attempt metadata only (`questions=[]`).
   - Attempt limits (`max_attempts`) and session TTL (`expires_at`) are enforced, and question-based verification explicitly disclaims that it is not absolute legal proof.
5. **Rate Limiting:** Sliding-window in-memory rate limiter (`backend/app/utils/rate_limit.py`) protects `POST /api/v1/auth/login` and `POST /api/v1/verification/{match_id}/answer`, returning HTTP `429` with `Retry-After`.
6. **File Upload Security:**
   - Only `JPEG`, `PNG`, and `WEBP` allowed (`Content-Type` + Pillow `Image.open` + `verify()` + `load()`).
   - Maximum upload size enforced (`5 MB` default -> HTTP `413`; invalid/corrupted file -> HTTP `415`).
   - UUID-generated filenames stored inside `UPLOAD_DIR` with `os.path.commonpath` traversal verification.
   - Uploaded images are NOT served as public static files; `GET /api/v1/items/{item_id}/image` requires owner or admin authorization.
7. **QR Code Privacy:** Recovery-point QR codes encode only `findit://recovery-points/{id}` with zero user PII.
8. **CORS & Error Hygiene:** `CORS_ORIGINS` is env-configured; unhandled exceptions return `500` with a generic safe message and no stack traces.
