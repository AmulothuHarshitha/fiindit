"""Authentication, JWT, password security, and rate-limiting tests."""

from fastapi.testclient import TestClient

from app.utils.rate_limit import rate_limiter


def test_register_login_me_and_logout(client: TestClient) -> None:
    # Weak password rejected
    weak = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Weak User",
            "email": "weak@example.com",
            "password": "short",
        },
    )
    assert weak.status_code == 422

    # Valid registration
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Rahul Sharma",
            "email": "rahul@example.com",
            "password": "StrongPassword1",
            "phone_number": "+91-9000000001",
        },
    )
    assert reg.status_code == 201
    reg_data = reg.json()
    assert reg_data["email"] == "rahul@example.com"
    assert "hashed_password" not in reg_data
    assert "password" not in reg_data

    # Duplicate email rejected with 409
    dup = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Rahul Duplicate",
            "email": "RAHUL@example.com",
            "password": "StrongPassword1",
        },
    )
    assert dup.status_code == 409

    # Wrong password rejected with 401
    bad_login = client.post(
        "/api/v1/auth/login",
        json={"email": "rahul@example.com", "password": "WrongPassword1"},
    )
    assert bad_login.status_code == 401

    # Valid login
    login = client.post(
        "/api/v1/auth/login",
        json={"email": "rahul@example.com", "password": "StrongPassword1"},
    )
    assert login.status_code == 200
    token_data = login.json()
    token = token_data["access_token"]
    assert token_data["token_type"] == "bearer"
    assert "expires_at" in token_data

    headers = {"Authorization": f"Bearer {token}"}

    # Protected /auth/me
    me = client.get("/api/v1/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["email"] == "rahul@example.com"

    # Profile update
    upd = client.put(
        "/api/v1/users/me",
        headers=headers,
        json={"full_name": "Rahul S."},
    )
    assert upd.status_code == 200
    assert upd.json()["full_name"] == "Rahul S."

    # Logout revokes token
    logout = client.post("/api/v1/auth/logout", headers=headers)
    assert logout.status_code == 200

    # Reusing logged-out token is rejected
    after_logout = client.get("/api/v1/auth/me", headers=headers)
    assert after_logout.status_code == 401


def test_invalid_and_missing_tokens_rejected(client: TestClient) -> None:
    no_auth = client.get("/api/v1/auth/me")
    assert no_auth.status_code == 401

    bad_auth = client.get(
        "/api/v1/auth/me", headers={"Authorization": "Bearer not.a.jwt"}
    )
    assert bad_auth.status_code == 401


def test_login_rate_limiting(client: TestClient, test_settings) -> None:
    test_settings.rate_limit_login_max_requests = 2
    rate_limiter.reset()

    client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Rate User",
            "email": "rate@example.com",
            "password": "StrongPassword1",
        },
    )

    for _ in range(2):
        r = client.post(
            "/api/v1/auth/login",
            json={"email": "rate@example.com", "password": "WrongPassword1"},
        )
        assert r.status_code == 401

    blocked = client.post(
        "/api/v1/auth/login",
        json={"email": "rate@example.com", "password": "WrongPassword1"},
    )
    assert blocked.status_code == 429
    assert "Retry-After" in blocked.headers
