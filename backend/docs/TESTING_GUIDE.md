# FindIt AI – Phase 2 Testing Guide

## 1. Test Isolation
- Phase 2 tests in `backend/tests/` use isolated temporary SQLite databases (`tmp_path / "test_findit.db"`) and temporary upload/QR directories. They never touch the development `findit.db` or `backend/uploads/`.
- Ordinary unit/API tests inject deterministic mock CLIP & SentenceTransformer models into the real Phase 1 `OrchestratorAgent` so the full pipeline runs without requiring 1.5 GB model downloads.
- Optional real-model integration tests (`@pytest.mark.integration`) are skipped by default and execute when `--run-integration` is passed after downloading pretrained weights.

## 2. Running Tests (Windows PowerShell)

**Run all Phase 1 + Phase 2 unit tests:**
```powershell
.\.venv\Scripts\python.exe -m pytest tests/ backend/tests/ -v
```

**Run Phase 2 backend tests only:**
```powershell
.\.venv\Scripts\python.exe -m pytest backend/tests/ -v
```

**Run real-model integration tests (requires Phase 1 ML dependencies + `scripts/download_models.py`):**
```powershell
.\.venv\Scripts\python.exe -m pytest tests/ backend/tests/ -v --run-integration
```
