"""Tests for Agent 1: ImageMatchingAgent."""

from pathlib import Path
import pytest

from agents.image_matching_agent import ImageMatchingAgent, _ClipModelRegistry
from core.schemas import ProcessingStatus
from tests.conftest import create_solid_png


def test_identical_images_return_max_similarity(tmp_path: Path, mock_clip_pair) -> None:
    model, processor = mock_clip_pair
    img_path = create_solid_png(tmp_path / "bag.png", rgb=(20, 20, 22), accent_rgb=(210, 30, 30))
    agent = ImageMatchingAgent(model=model, processor=processor)

    res = agent.execute({"lost_image_path": str(img_path), "found_image_path": str(img_path)})
    assert res.status == ProcessingStatus.SUCCESS
    assert res.similarity_score == pytest.approx(1.0, abs=1e-4)
    assert res.model == "openai/clip-vit-base-patch32"


def test_same_object_different_lighting_vs_different_object(
    tmp_path: Path, mock_clip_pair
) -> None:
    model, processor = mock_clip_pair
    bag_a = create_solid_png(tmp_path / "bag_a.png", rgb=(20, 20, 25), accent_rgb=(200, 30, 30))
    bag_a_angle2 = create_solid_png(
        tmp_path / "bag_a_angle2.png", rgb=(32, 32, 38), accent_rgb=(185, 35, 35)
    )
    wallet = create_solid_png(
        tmp_path / "wallet.png", rgb=(175, 120, 75), accent_rgb=(190, 140, 90)
    )

    agent = ImageMatchingAgent(model=model, processor=processor)
    same_res = agent.execute(
        {"lost_image_path": str(bag_a), "found_image_path": str(bag_a_angle2)}
    )
    diff_res = agent.execute(
        {"lost_image_path": str(bag_a), "found_image_path": str(wallet)}
    )

    assert same_res.status == ProcessingStatus.SUCCESS
    assert diff_res.status == ProcessingStatus.SUCCESS
    assert same_res.similarity_score is not None
    assert diff_res.similarity_score is not None
    assert same_res.similarity_score > diff_res.similarity_score
    assert same_res.similarity_score > 0.85


def test_invalid_corrupted_image_returns_failed_status(tmp_path: Path, mock_clip_pair) -> None:
    model, processor = mock_clip_pair
    good_img = create_solid_png(tmp_path / "good.png", rgb=(15, 15, 15))
    bad_img = tmp_path / "corrupt.png"
    bad_img.write_bytes(b"not a real png image")

    agent = ImageMatchingAgent(model=model, processor=processor)
    res = agent.execute({"lost_image_path": str(good_img), "found_image_path": str(bad_img)})

    assert res.status == ProcessingStatus.FAILED
    assert res.similarity_score is None
    assert res.error is not None
    assert res.error.error_code == "IMAGE_PROCESSING_ERROR"


def test_missing_image_path_and_none_input(tmp_path: Path, mock_clip_pair) -> None:
    model, processor = mock_clip_pair
    good_img = create_solid_png(tmp_path / "good.png", rgb=(15, 15, 15))
    agent = ImageMatchingAgent(model=model, processor=processor)

    # None input -> SKIPPED cleanly
    skipped_res = agent.execute({"lost_image_path": str(good_img), "found_image_path": None})
    assert skipped_res.status == ProcessingStatus.SKIPPED
    assert skipped_res.similarity_score is None

    # Non-existent path -> FAILED cleanly
    missing_file_res = agent.execute(
        {"lost_image_path": str(good_img), "found_image_path": str(tmp_path / "does_not_exist.png")}
    )
    assert missing_file_res.status == ProcessingStatus.FAILED
    assert missing_file_res.error is not None
    assert missing_file_res.error.error_code == "IMAGE_PROCESSING_ERROR"


def test_clip_registry_reuse_behavior() -> None:
    _ClipModelRegistry.clear()
    sentinel = (object(), object())
    _ClipModelRegistry._cache[("openai/clip-vit-base-patch32", "cpu", True, "cache")] = sentinel
    loaded = _ClipModelRegistry.get_or_load("openai/clip-vit-base-patch32", "cpu", "cache", True)
    assert loaded is sentinel
    _ClipModelRegistry.clear()


@pytest.mark.integration
def test_real_clip_model_integration() -> None:
    demo_dir = Path("data/sample_demo_items")
    img1 = demo_dir / "rahul_black_laptop_bag_red_keychain.jpg"
    img2 = demo_dir / "priya_found_dark_backpack_angle2.jpg"
    img3 = demo_dir / "unrelated_brown_wallet.jpg"
    if not (img1.exists() and img2.exists() and img3.exists()):
        pytest.skip("Demo images not present.")

    agent = ImageMatchingAgent()
    match_res = agent.execute({"lost_image_path": str(img1), "found_image_path": str(img2)})
    diff_res = agent.execute({"lost_image_path": str(img1), "found_image_path": str(img3)})
    assert match_res.status == ProcessingStatus.SUCCESS
    assert diff_res.status == ProcessingStatus.SUCCESS
    assert (match_res.similarity_score or 0.0) > (diff_res.similarity_score or 0.0)


@pytest.mark.integration
def test_real_clip_bottle_scenarios(tmp_path: Path) -> None:
    """Verify real CLIP embeddings across same image, different angle, altered background,
    different category, and unrelated object using real photographs."""
    from PIL import Image, ImageDraw

    bottle_a = Path("backend/uploads/a63c13689f9248e5bb6a505d92e7d88d.jpg")
    bottle_b = Path("backend/uploads/f64817ab9a1c4eec82a46facb6d14921.jpg")
    unrelated_wallet = Path("data/sample_demo_items/unrelated_brown_wallet.jpg")
    diff_category_bag = Path("data/sample_demo_items/rahul_black_laptop_bag_red_keychain.jpg")

    if not (
        bottle_a.exists()
        and bottle_b.exists()
        and unrelated_wallet.exists()
        and diff_category_bag.exists()
    ):
        pytest.skip("Real water bottle / demo images not present.")

    # Create a cropped + rotated variant on a light slate studio background to test background change
    with Image.open(bottle_b) as im:
        rgb = im.convert("RGB")
        w, h = rgb.size
        crop = rgb.crop((int(w * 0.15), int(h * 0.1), int(w * 0.85), int(h * 0.9)))
        canvas = Image.new("RGB", (w, h), (225, 232, 240))
        resized = crop.resize((int(w * 0.55), int(h * 0.72)))
        canvas.paste(resized, (int(w * 0.22), int(h * 0.14)))
        alt_bg_path = tmp_path / "bottle_alt_bg.jpg"
        canvas.save(alt_bg_path, format="JPEG")

    # Create a distinct bright orange sports bottle silhouette for different-bottle test
    diff_bottle = Image.new("RGB", (320, 320), (240, 245, 248))
    diff_draw = ImageDraw.Draw(diff_bottle)
    diff_draw.rectangle([120, 60, 200, 280], fill=(235, 110, 20))
    diff_draw.rectangle([140, 35, 180, 60], fill=(40, 140, 220))
    diff_bottle_path = tmp_path / "orange_sport_bottle.png"
    diff_bottle.save(diff_bottle_path, format="PNG")

    agent = ImageMatchingAgent()

    identical = agent.execute({"lost_image_path": str(bottle_a), "found_image_path": str(bottle_a)})
    diff_angle = agent.execute({"lost_image_path": str(bottle_a), "found_image_path": str(bottle_b)})
    diff_bg = agent.execute({"lost_image_path": str(bottle_a), "found_image_path": str(alt_bg_path)})
    other_bottle = agent.execute({"lost_image_path": str(bottle_a), "found_image_path": str(diff_bottle_path)})
    diff_obj = agent.execute({"lost_image_path": str(bottle_a), "found_image_path": str(unrelated_wallet)})
    diff_cat = agent.execute({"lost_image_path": str(bottle_a), "found_image_path": str(diff_category_bag)})

    for res in (identical, diff_angle, diff_bg, other_bottle, diff_obj, diff_cat):
        assert res.status == ProcessingStatus.SUCCESS
        assert res.similarity_score is not None

    assert (identical.similarity_score or 0.0) >= 0.99
    assert (diff_angle.similarity_score or 0.0) > (other_bottle.similarity_score or 0.0)
    assert (diff_angle.similarity_score or 0.0) > (diff_obj.similarity_score or 0.0)
    assert (diff_angle.similarity_score or 0.0) > (diff_cat.similarity_score or 0.0)
    assert (diff_bg.similarity_score or 0.0) > (diff_obj.similarity_score or 0.0)
