# FindIt AI – AI Model Documentation

## 1. Pretrained Models Used

### 1.1 Visual Similarity Model
- **Model ID:** `openai/clip-vit-base-patch32` (Hugging Face Transformers `CLIPModel` + `CLIPProcessor`)
- **Purpose:** Encodes lost and found item photographs into normalized 512-dimensional visual embeddings and compares them with cosine similarity (`ImageMatchingAgent`).
- **Key Limitations:**
  - **Visual similarity != physical identity:** Two mass-produced black laptop bags of the same brand/style will achieve a high CLIP score even if they are distinct physical items.
  - Sensitive to extreme occlusion, heavy motion blur, or tiny distinguishing marks (e.g., small zipper scratches).
  - Must always be paired with `ObjectDiscriminationAgent` and `OwnershipVerificationAgent`.

### 1.2 Multilingual Semantic Embedding Model
- **Model ID:** `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2`
- **Purpose:** Maps item descriptions across paraphrases and supported languages (English, Hindi, Telugu) into a shared 384-dimensional vector space (`SemanticMatchingAgent`).
- **Key Limitations:**
  - Code-mixed Romanized phrases (e.g., Tenglish `"college bus lo poyindi"` or Hinglish `"bus mein kho gaya"`) may yield slightly lower cosine scores than pure native scripts because tokenizers see subword fragments.
  - Semantic embeddings measure topical/meaning closeness, not attribute consistency—two contradictory descriptions (`"black bag with red keychain"` vs `"black bag with blue keychain"`) still share high semantic overlap, which is why `ObjectDiscriminationAgent` explicitly penalizes attribute conflicts.

### 1.3 Language Detection (`langdetect`) & Script/Lexicon Heuristics
- **Purpose:** Identifies English, Telugu (Telugu script + Romanized markers), and Hindi (Devanagari + Romanized markers) in `MultilingualAgent` and `SemanticMatchingAgent`.
- **Key Limitations:**
  - Very short inputs (< 4 words) or heavy code-mixing can reduce statistical language detection reliability; the agent reports `"Unknown"` or `None` instead of fabricating certainty when evidence is insufficient.

### 1.4 Ownership Verification Cryptography
- **Mechanism:** Standard library `hashlib.pbkdf2_hmac("sha256", ...)` with 120,000 iterations, 16-byte per-question random salts (`secrets.token_bytes`), and constant-time comparison (`hmac.compare_digest`).
- **Limitations:**
  - Question-based verification reduces false claims and protects private answers from plaintext leakage, but **cannot serve as absolute proof of legal ownership** (e.g., if a finder already observed an external feature or if two people know a common detail).

## 2. Hardware Requirements

| Mode | Minimum RAM | Disk Cache | Notes |
|---|---|---|---|
| **CPU (Student Laptop)** | 8 GB RAM (16 GB recommended) | ~1.5 GB | Tested design target; inference takes ~0.2–1.5s per image/text batch after initial model load. |
| **GPU (CUDA)** | 4 GB+ VRAM + 8 GB RAM | ~1.5 GB | Automatically used if `torch.cuda.is_available()` returns `True` (`FINDIT_DEVICE=auto`). |

## 3. Model Cache & Offline Loading

- **Default Cache Path:** `~/.cache/huggingface` (e.g., `C:\Users\<username>\.cache\huggingface` on Windows).
- **Custom Cache Path:** Set `FINDIT_MODEL_CACHE_DIR` or `HF_HOME` in `.env`.
- **Lazy Loading & Reuse:** `_ClipModelRegistry` and `_SentenceModelRegistry` cache loaded models in memory per `(model_name, device, local_files_only, cache_dir)` tuple so models are never reloaded repeatedly across requests.
- **Offline Loading:**
  1. Run `python scripts/download_models.py --verify-offline` once while online.
  2. Set `FINDIT_OFFLINE_MODE=true` in `.env` to load strictly from local cache without network calls.
