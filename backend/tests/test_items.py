"""Item CRUD, image validation, and authorization tests."""

import json
from fastapi.testclient import TestClient

from backend.tests.conftest import make_png_bytes, register_and_login


def test_create_list_update_close_and_delete_items(client: TestClient) -> None:
    rahul_headers, _ = register_and_login(client, "Rahul", "rahul_item@example.com")
    other_headers, _ = register_and_login(client, "Other", "other_item@example.com")

    img_bytes = make_png_bytes((20, 20, 25), accent_rgb=(210, 30, 30))

    # Create lost item with image and private_features
    lost_resp = client.post(
        "/api/v1/items/lost",
        headers=rahul_headers,
        data={
            "item_name": "Black Laptop Bag",
            "category": "bag",
            "description": "Black laptop bag with a red keychain",
            "color": "black",
            "identifying_features": json.dumps(
                {"accessories": ["red keychain"], "distinctive_marks": ["side pocket"]}
            ),
            "private_features": json.dumps(
                [
                    {
                        "feature_id": "pf1",
                        "question": "What keychain is on the zipper?",
                        "answer": "Red keychain",
                    }
                ]
            ),
            "location": "College Bus Stop A",
        },
        files={"image": ("bag.png", img_bytes, "image/png")},
    )
    assert lost_resp.status_code == 201, lost_resp.text
    lost_data = lost_resp.json()
    assert lost_data["has_image"] is True
    assert lost_data["has_private_verification"] is True
    assert "Red keychain" not in json.dumps(lost_data)
    assert "private_challenge_records" not in lost_data

    item_id = lost_data["id"]

    # Create found item without image
    found_resp = client.post(
        "/api/v1/items/found",
        headers=other_headers,
        data={
            "item_name": "Dark Backpack",
            "category": "bag",
            "description": "Found dark backpack near bus stop B",
            "color": "dark",
            "location": "Bus Stop B",
        },
    )
    assert found_resp.status_code == 201

    # Owner can list and filter own items only
    list_resp = client.get(
        "/api/v1/items?report_type=lost&category=bag&status=active",
        headers=rahul_headers,
    )
    assert list_resp.status_code == 200
    assert list_resp.json()["meta"]["total_items"] == 1

    # Other user cannot view Rahul's private item or download its image
    assert client.get(f"/api/v1/items/{item_id}", headers=other_headers).status_code == 403
    assert (
        client.get(f"/api/v1/items/{item_id}/image", headers=other_headers).status_code
        == 403
    )

    # Owner can download image
    img_dl = client.get(f"/api/v1/items/{item_id}/image", headers=rahul_headers)
    assert img_dl.status_code == 200
    assert len(img_dl.content) > 0

    # Owner can update
    upd = client.put(
        f"/api/v1/items/{item_id}",
        headers=rahul_headers,
        json={"brand": "Dell"},
    )
    assert upd.status_code == 200
    assert upd.json()["brand"] == "Dell"

    # Owner can close and delete
    closed = client.post(f"/api/v1/items/{item_id}/close", headers=rahul_headers)
    assert closed.status_code == 200
    assert closed.json()["status"] == "closed"

    deleted = client.delete(f"/api/v1/items/{item_id}", headers=rahul_headers)
    assert deleted.status_code == 200


def test_image_upload_security_rejects_fake_and_oversized_files(
    client: TestClient,
) -> None:
    headers, _ = register_and_login(client, "Upload Tester", "upload@example.com")

    # Spoofed content-type / corrupted image bytes -> 415
    fake_img = client.post(
        "/api/v1/items/lost",
        headers=headers,
        data={"item_name": "Wallet", "description": "Lost wallet"},
        files={"image": ("evil.png", b"#!/bin/sh\necho pwned", "image/png")},
    )
    assert fake_img.status_code == 415

    # Unsupported media type -> 415
    txt_file = client.post(
        "/api/v1/items/lost",
        headers=headers,
        data={"item_name": "Wallet", "description": "Lost wallet"},
        files={"image": ("notes.txt", b"hello", "text/plain")},
    )
    assert txt_file.status_code == 415

    # Oversized upload (> 1 MB test setting) -> 413
    too_big = b"\x89PNG\r\n\x1a\n" + (b"0" * (1024 * 1024 + 100))
    big_resp = client.post(
        "/api/v1/items/lost",
        headers=headers,
        data={"item_name": "Wallet", "description": "Lost wallet"},
        files={"image": ("big.png", too_big, "image/png")},
    )
    assert big_resp.status_code == 413


def test_image_association_unique_versioned_urls_and_no_stale_reuse(
    client: TestClient,
) -> None:
    """Ensure every item gets a unique non-cacheable image URL and exact match association."""
    owner_h, _ = register_and_login(client, "Image Owner", "img_owner@example.com")
    finder_h, _ = register_and_login(client, "Image Finder", "img_finder@example.com")

    book_bytes = make_png_bytes((240, 220, 180), accent_rgb=(180, 40, 40))
    bag_bytes = make_png_bytes((20, 20, 25), accent_rgb=(210, 30, 30))
    found_bag_bytes = make_png_bytes((25, 25, 30), accent_rgb=(200, 35, 35))

    # 1. User 1 submits a lost Book, then deletes it (SQLite may reuse its ID next!)
    book_resp = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Physics Notebook",
            "category": "documents",
            "description": "Spiral notebook lost near university library",
            "color": "yellow",
        },
        files={"image": ("book.png", book_bytes, "image/png")},
    )
    assert book_resp.status_code == 201
    book_data = book_resp.json()
    assert "?v=" in (book_data["image_url"] or "")
    assert client.delete(f"/api/v1/items/{book_data['id']}", headers=owner_h).status_code == 200

    # 2. User 1 submits a separate persistent Notebook AND a new Lost Bag
    notebook_resp = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Notebook Reserve",
            "category": "documents",
            "description": "Blue spiral notebook",
            "color": "blue",
        },
        files={"image": ("notebook.png", book_bytes, "image/png")},
    ).json()

    bag_resp = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Black Bag",
            "category": "bag",
            "description": "Black backpack lost near Vijayawada bus stand",
            "color": "black",
        },
        files={"image": ("bag.png", bag_bytes, "image/png")},
    )
    assert bag_resp.status_code == 201
    bag_data = bag_resp.json()

    # Version token prevents stale HTTP caching even if item IDs collide after deletion
    assert "?v=" in (bag_data["image_url"] or "")
    assert bag_data["image_url"] != book_data["image_url"]
    assert notebook_resp["image_url"] != bag_data["image_url"]

    img_res = client.get(f"/api/v1/items/{bag_data['id']}/image", headers=owner_h)
    assert img_res.status_code == 200
    assert "no-store" in img_res.headers.get("cache-control", "")
    assert img_res.content == bag_bytes

    # 3. User 2 reports Found Bag -> automatic match associates lost_item_id=bag_data['id']
    found_bag = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Black Backpack",
            "category": "bag",
            "description": "Bag found at Vijayawada bus stand",
            "color": "black",
        },
        files={"image": ("found_bag.png", found_bag_bytes, "image/png")},
    )
    assert found_bag.status_code == 201
    found_id = found_bag.json()["id"]

    # Match detail carries exact lost_item_preview matching bag_data['id'], never notebook_resp['id']
    matches = client.get("/api/v1/matching/my-matches", headers=owner_h).json()["lost_matches"]
    assert len(matches) >= 1
    bag_match = next(m for m in matches if m["lost_item_id"] == bag_data["id"])
    detail = client.get(f"/api/v1/matching/matches/{bag_match['match_id']}", headers=owner_h).json()
    assert detail["lost_item_id"] == bag_data["id"]
    assert detail["found_item_id"] == found_id
    assert detail["lost_item_preview"]["id"] == bag_data["id"]
    assert detail["lost_item_preview"]["category"] == "bag"
    assert detail["lost_item_preview"]["image_url"] == bag_data["image_url"]

    # Privacy preserved: owner cannot access finder's image, finder cannot access owner's image; finder can inspect match without owner's image URL
    assert client.get(f"/api/v1/items/{found_id}/image", headers=owner_h).status_code == 403
    assert client.get(f"/api/v1/items/{bag_data['id']}/image", headers=finder_h).status_code == 403
    finder_detail = client.get(f"/api/v1/matching/matches/{bag_match['match_id']}", headers=finder_h)
    assert finder_detail.status_code == 200
    assert finder_detail.json()["viewer_role"] == "finder"
    assert finder_detail.json()["lost_item_preview"]["image_url"] is None
    assert finder_detail.json()["found_item_preview"]["image_url"] is not None
