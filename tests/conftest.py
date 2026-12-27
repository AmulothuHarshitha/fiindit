"""Shared pytest fixtures, test image generators, and deterministic AI model mocks."""

import os
import re
import struct
import zlib
from pathlib import Path
from typing import Any, Dict, List, Tuple
import numpy as np
import pytest


def pytest_addoption(parser: pytest.Parser) -> None:
    parser.addoption(
        "--run-integration",
        action="store_true",
        default=False,
        help="Run optional integration tests that require downloaded pretrained models.",
    )


def pytest_configure(config: pytest.Config) -> None:
    config.addinivalue_line(
        "markers",
        "integration: marks tests requiring real downloaded pretrained models (deselected by default).",
    )


def pytest_collection_modifyitems(
    config: pytest.Config, items: List[pytest.Item]
) -> None:
    run_int = config.getoption("--run-integration") or (
        os.getenv("FINDIT_RUN_INTEGRATION", "false").lower() in {"1", "true", "yes"}
    )
    if run_int:
        return
    skip_marker = pytest.mark.skip(
        reason="Integration test skipped by default; pass --run-integration after downloading models."
    )
    for item in items:
        if "integration" in item.keywords:
            item.add_marker(skip_marker)


def create_solid_png(
    path: Path,
    rgb: Tuple[int, int, int],
    accent_rgb: Tuple[int, int, int] = None,
    size: int = 32,
) -> Path:
    """Create a valid PNG file using Pillow if available, or pure-Python zlib fallback."""
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        from PIL import Image, ImageDraw

        img = Image.new("RGB", (size, size), rgb)
        if accent_rgb is not None:
            draw = ImageDraw.Draw(img)
            draw.rectangle([size // 3, size // 3, (2 * size) // 3, (2 * size) // 3], fill=accent_rgb)
        img.save(path, format="PNG")
        return path
    except ImportError:
        rows = []
        for y in range(size):
            row = bytearray([0])
            for x in range(size):
                use_accent = (
                    accent_rgb is not None
                    and size // 3 <= x <= (2 * size) // 3
                    and size // 3 <= y <= (2 * size) // 3
                )
                pixel = accent_rgb if use_accent else rgb
                row.extend(pixel)
            rows.append(bytes(row))
        raw = b"".join(rows)

        def chunk(tag: bytes, data: bytes) -> bytes:
            return (
                struct.pack("!I", len(data))
                + tag
                + data
                + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)
            )

        ihdr = struct.pack("!IIBBBBB", size, size, 8, 2, 0, 0, 0)
        png_bytes = (
            b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", zlib.compress(raw))
            + chunk(b"IEND", b"")
        )
        path.write_bytes(png_bytes)
        return path


class MockCLIPProcessor:
    """Lightweight stand-in for CLIPProcessor converting PIL images into feature arrays."""

    def __call__(self, images: Any, return_tensors: str = "pt") -> Dict[str, np.ndarray]:
        img = images[0] if isinstance(images, list) else images
        arr = np.asarray(img, dtype=np.float32) / 255.0
        mean_rgb = arr.mean(axis=(0, 1))
        std_rgb = arr.std(axis=(0, 1))
        # Center-crop mean captures accent features (e.g. red vs blue keychain)
        h, w, _ = arr.shape
        center = arr[h // 4 : (3 * h) // 4, w // 4 : (3 * w) // 4].mean(axis=(0, 1))
        # Brightness & dark-region ratio help differentiate black bags from tan wallets
        dark_ratio = np.array([float((arr.mean(axis=2) < 0.35).mean())], dtype=np.float32)
        feat = np.concatenate([mean_rgb, center * 1.5, std_rgb, dark_ratio]).astype(np.float32)
        return {"pixel_values": feat.reshape(1, -1)}


class MockCLIPModel:
    """Deterministic visual embedding stand-in for CLIPModel."""

    def get_image_features(self, **inputs: Any) -> np.ndarray:
        vec = np.asarray(inputs["pixel_values"], dtype=np.float32).reshape(-1)
        # Pad/project into 16 dims stably
        proj = np.zeros(16, dtype=np.float32)
        proj[: len(vec)] = vec
        # Add small non-zero bias so dark zero-RGB images remain unit-normalizable
        proj[-1] = 0.25
        norm = float(np.linalg.norm(proj)) or 1.0
        return (proj / norm).reshape(1, -1)


class MockSentenceModel:
    """Deterministic multilingual concept-space encoder for unit tests."""

    _CONCEPT_GROUPS: List[Tuple[str, ...]] = [
        ("bag", "backpack", "laptop", "rucksack", "ब्याग", "बैग", "బ్యాగ్", "ల్యాప్"),
        ("black", "dark", "charcoal", "kala", "nalla", "काला", "నల్ల"),
        ("red", "crimson", "laal", "erupu", "लाल", "ఎరుపు"),
        ("blue", "navy", "neela", "नीला", "నీలం"),
        ("keychain", "accessory", "charm", "కీచైన్", "कीचेन"),
        ("bus", "stop", "college", "station", "बస్సు", "बस", "కాలేజ్", "कॉलेज"),
        ("wallet", "leather", "brown", "purse", "बटुआ", "పర్సు"),
        ("lost", "poyindi", "kho", "gaya", "పోయింది", "खो"),
        ("found", "dorikindi", "mila", "దొరికింది", "मिला"),
        ("brand", "nike", "dell", "fossil"),
    ]

    def encode(
        self, sentences: List[str], normalize_embeddings: bool = True
    ) -> np.ndarray:
        vectors: List[np.ndarray] = []
        for text in sentences:
            lowered = (text or "").lower()
            vec = np.zeros(len(self._CONCEPT_GROUPS) + 2, dtype=np.float32)
            for idx, group in enumerate(self._CONCEPT_GROUPS):
                hits = sum(1 for term in group if term in lowered)
                if hits:
                    vec[idx] = float(min(2.0, hits))
            # Character trigram fallback signal for completely novel terms
            tokens = re.findall(r"[\w]+", lowered)
            vec[-2] = 0.1 * min(len(tokens), 5)
            vec[-1] = 0.05
            if normalize_embeddings:
                norm = float(np.linalg.norm(vec)) or 1.0
                vec = vec / norm
            vectors.append(vec)
        return np.vstack(vectors)


@pytest.fixture
def mock_clip_pair() -> Tuple[MockCLIPModel, MockCLIPProcessor]:
    return MockCLIPModel(), MockCLIPProcessor()


@pytest.fixture
def mock_sentence_model() -> MockSentenceModel:
    return MockSentenceModel()
