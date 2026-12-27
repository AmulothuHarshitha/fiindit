"""End-to-end Phase 1 demonstration script (Rahul & Priya synthetic scenario)."""

import json
import sys
from pathlib import Path
from typing import List

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from agents.config import AgentSystemConfig
from agents.orchestrator_agent import OrchestratorAgent
from agents.ownership_verification_agent import OwnershipVerificationAgent
from core.exceptions import ModelLoadError
from core.schemas import ItemReport, OrchestratorInput, ProcessingStatus, RouteDefinition


def _check_runtime_dependencies() -> List[str]:
    missing: List[str] = []
    for mod in ("torch", "transformers", "sentence_transformers", "PIL", "numpy"):
        try:
            __import__(mod)
        except ImportError:
            missing.append(mod)
    return missing


def _load_demo_data():
    lost_raw = json.loads(
        (ROOT_DIR / "data" / "sample_lost_reports.json").read_text(encoding="utf-8")
    )
    found_raw = json.loads(
        (ROOT_DIR / "data" / "sample_found_reports.json").read_text(encoding="utf-8")
    )
    routes_raw = json.loads(
        (ROOT_DIR / "data" / "sample_routes.json").read_text(encoding="utf-8")
    )

    lost_reports = [ItemReport.model_validate(item) for item in lost_raw["lost_reports"]]
    found_reports = [ItemReport.model_validate(item) for item in found_raw["found_reports"]]
    routes = [RouteDefinition.model_validate(item) for item in routes_raw["routes"]]
    return lost_reports, found_reports, routes


def main() -> int:
    print("=" * 72)
    print("FindIt AI - Phase 1 Agent System Demo (Synthetic Demonstration Data)")
    print("=" * 72)

    missing_deps = _check_runtime_dependencies()
    if missing_deps:
        print(
            "\n[SETUP ERROR] Cannot run live AI demo because required packages are missing: "
            + ", ".join(missing_deps),
            file=sys.stderr,
        )
        print(
            "Install dependencies and download models first:\n"
            "  python -m pip install -r requirements-phase1.txt\n"
            "  python scripts/download_models.py",
            file=sys.stderr,
        )
        return 1

    config = AgentSystemConfig.from_env(str(ROOT_DIR / ".env"))
    lost_reports, found_reports, routes = _load_demo_data()
    rahul_lost = lost_reports[0]

    # Resolve image paths relative to project root
    if rahul_lost.image_path:
        rahul_lost.image_path = str(ROOT_DIR / rahul_lost.image_path)
    for rep in found_reports:
        if rep.image_path:
            rep.image_path = str(ROOT_DIR / rep.image_path)

    print(f"\n1. LOST REPORT RECEIVED: {rahul_lost.report_id} ({rahul_lost.reporter_name})")
    print(f"   Description : {rahul_lost.description}")
    print(f"   Location    : {rahul_lost.location} @ {rahul_lost.reported_at}")
    print(f"   Image       : {rahul_lost.image_path}")

    print(f"\n2. FOUND REPORTS RECEIVED ({len(found_reports)} reports, including negative cases):")
    for rep in found_reports:
        print(f"   - {rep.report_id} ({rep.reporter_name}) | {rep.location} | {rep.description}")

    orchestrator = OrchestratorAgent(config=config)
    try:
        # Probe models upfront so missing weights fail loudly instead of silently degrading
        orchestrator.image_agent._get_model_and_processor()
        orchestrator.semantic_agent._get_model()
    except ModelLoadError as exc:
        print(f"\n[MODEL SETUP ERROR] {exc.message}", file=sys.stderr)
        print(
            "Download pretrained weights before running the demo:\n"
            "  python scripts/download_models.py",
            file=sys.stderr,
        )
        return 1

    result = orchestrator.execute(
        OrchestratorInput(
            lost_report=rahul_lost,
            found_reports=found_reports,
            routes=routes,
        )
    )

    if result.status != ProcessingStatus.SUCCESS:
        print(f"\n[ERROR] Orchestrator failed: {result.error}", file=sys.stderr)
        return 1

    priya_match = next(
        (m for m in result.ranked_matches if m.found_report.report_id == "FOUND_DEMO_001"),
        result.ranked_matches[0],
    )

    print("\n3. IMAGE MATCHING RESULT (Rahul vs Priya):")
    if priya_match.image_result and priya_match.image_result.similarity_score is not None:
        print(
            f"   Score: {priya_match.image_result.similarity_score:.4f} "
            f"(model={priya_match.image_result.model}, device={priya_match.image_result.device})"
        )
    else:
        print(f"   Unavailable: {priya_match.image_result}")

    print("\n4. SEMANTIC MATCHING RESULT (Rahul vs Priya):")
    if priya_match.semantic_result and priya_match.semantic_result.semantic_similarity_score is not None:
        print(
            f"   Score: {priya_match.semantic_result.semantic_similarity_score:.4f} "
            f"(model={priya_match.semantic_result.model})"
        )
        print(f"   Common concepts: {priya_match.semantic_result.common_concepts}")
    else:
        print(f"   Unavailable: {priya_match.semantic_result}")

    print("\n5. ATTRIBUTE COMPARISON (Rahul vs Priya):")
    if priya_match.discrimination_result:
        print(f"   Compatibility Score : {priya_match.discrimination_result.compatibility_score:.4f}")
        print(f"   Common Attributes   : {priya_match.discrimination_result.common_attributes}")
        print(f"   Conflicts           : {priya_match.discrimination_result.conflicting_attributes}")
        print(f"   Missing Attributes  : {priya_match.discrimination_result.missing_attributes}")

    print("\n6. JOURNEY COMPATIBILITY:")
    if result.journey_analysis:
        print(f"   Last Confirmed Stop : {result.journey_analysis.last_confirmed_possession_location}")
        print(f"   Summary             : {result.journey_analysis.explanation}")
        print(f"   Journey Scores      : {result.journey_analysis.report_journey_scores}")

    print("\n7. COMBINED RANKING (All Found Reports):")
    for cand in result.ranked_matches:
        print(
            f"   #{cand.rank} | {cand.found_report.report_id:24s} | "
            f"Score={cand.overall_score:.4f} | Tier={cand.candidate_tier.value:18s} | "
            f"Coverage={cand.signal_breakdown.evidence_coverage:.0%}"
        )

    print("\n8. EXPLANATION (Top Candidate):")
    if priya_match.explanation:
        for line in priya_match.explanation.summary_text.splitlines():
            print(f"   {line}")

    print("\n9. NOTIFICATION EVENT(S):")
    for notif in result.notifications:
        print(f"   [{notif.notification_id}] -> {notif.recipient_id} | {notif.title}")
        print(f"   Message: {notif.message}")

    print("\n10. OWNERSHIP VERIFICATION PENDING:")
    verifier = OwnershipVerificationAgent(config=config.verification)
    challenge = verifier.create_challenge(
        {
            "report_id": rahul_lost.report_id,
            "claimant_id": "demo_claimant_001",
            "private_features": [pf.model_dump() for pf in rahul_lost.private_features],
        }
    )
    print(f"   Session ID : {challenge.session_id}")
    print(f"   Status     : {challenge.verification_status.value}")
    for q in challenge.questions:
        print(f"   Question ({q.question_id}): {q.question_text}")
    print(f"   Note       : {challenge.disclaimer}")

    if result.warnings:
        print("\nWarnings:")
        for w in result.warnings:
            print(f"   - {w}")

    print("\nDemo completed successfully.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
