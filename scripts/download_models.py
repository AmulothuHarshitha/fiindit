"""Pre-download and cache Phase 1 pretrained AI models for offline reuse."""

import argparse
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from agents.config import ModelConfig


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Download FindIt AI Phase 1 pretrained models to the local cache."
    )
    parser.add_argument(
        "--cache-dir",
        type=str,
        default=None,
        help="Optional override for HuggingFace/SentenceTransformers model cache directory.",
    )
    parser.add_argument(
        "--verify-offline",
        action="store_true",
        help="After download, verify loading with local_files_only=True.",
    )
    args = parser.parse_args()

    cfg = ModelConfig()
    cache_dir = args.cache_dir or cfg.cache_dir
    Path(cache_dir).mkdir(parents=True, exist_ok=True)

    print(f"Model cache directory: {cache_dir}")

    try:
        from transformers import CLIPModel, CLIPProcessor
        from sentence_transformers import SentenceTransformer
    except ImportError as exc:
        print(
            f"[ERROR] Missing required ML dependencies: {exc}\n"
            "Install dependencies first:\n"
            "  python -m pip install -r requirements-phase1.txt",
            file=sys.stderr,
        )
        return 1

    print(f"[1/2] Downloading CLIP model: {cfg.clip_model_name} ...")
    CLIPProcessor.from_pretrained(cfg.clip_model_name, cache_dir=cache_dir)
    CLIPModel.from_pretrained(cfg.clip_model_name, cache_dir=cache_dir)
    print("      CLIP model cached successfully.")

    print(f"[2/2] Downloading SentenceTransformer model: {cfg.semantic_model_name} ...")
    SentenceTransformer(cfg.semantic_model_name, cache_folder=cache_dir)
    print("      SentenceTransformer model cached successfully.")

    if args.verify_offline:
        print("Verifying offline load (local_files_only=True) ...")
        CLIPProcessor.from_pretrained(
            cfg.clip_model_name, cache_dir=cache_dir, local_files_only=True
        )
        CLIPModel.from_pretrained(
            cfg.clip_model_name, cache_dir=cache_dir, local_files_only=True
        )
        SentenceTransformer(
            cfg.semantic_model_name, cache_folder=cache_dir, local_files_only=True
        )
        print("Offline verification succeeded.")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
