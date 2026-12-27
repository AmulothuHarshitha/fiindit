"""Agent 8: Explainable AI Match Agent."""

from typing import Any, Dict, List, Optional

from agents.base_agent import BaseAgent
from core.exceptions import FindItError
from core.schemas import (
    CandidateTier,
    MatchExplanationInput,
    MatchExplanationOutput,
    ProcessingStatus,
)


def _rate_score(score: Optional[float]) -> str:
    if score is None:
        return "Unavailable"
    if score >= 0.80:
        return "Strong"
    if score >= 0.65:
        return "High"
    if score >= 0.45:
        return "Moderate"
    return "Low"


class MatchExplanationAgent(BaseAgent[MatchExplanationInput, MatchExplanationOutput]):
    """Generate deterministic, transparent human-readable match explanations."""

    name = "match_explanation"
    description = (
        "Synthesizes supporting, conflicting, and missing evidence across all AI agents "
        "into clear human-readable explanations and review recommendations."
    )
    input_schema = MatchExplanationInput

    def _run(self, validated_input: MatchExplanationInput) -> MatchExplanationOutput:
        positive: List[str] = []
        conflicting: List[str] = []
        unavailable: List[str] = []
        ratings: Dict[str, str] = {}

        # 1. Image matching evidence
        img_res = validated_input.image_result
        if img_res is not None and img_res.similarity_score is not None:
            rating = _rate_score(img_res.similarity_score)
            ratings["image_similarity"] = rating
            if img_res.similarity_score >= 0.65:
                positive.append(
                    f"Image similarity is {rating.lower()} ({img_res.similarity_score:.2f} via {img_res.model}); "
                    "note that visual similarity alone does not prove identical physical ownership."
                )
            elif img_res.similarity_score < 0.45:
                conflicting.append(
                    f"Image similarity is low ({img_res.similarity_score:.2f}), suggesting visual differences."
                )
        else:
            ratings["image_similarity"] = "Unavailable"
            reason = (
                img_res.error.error_message
                if img_res and img_res.error
                else "photograph missing or not processed"
            )
            unavailable.append(f"Image similarity unavailable ({reason}).")

        # 2. Semantic matching evidence
        sem_res = validated_input.semantic_result
        if sem_res is not None and sem_res.semantic_similarity_score is not None:
            rating = _rate_score(sem_res.semantic_similarity_score)
            ratings["description_similarity"] = rating
            if sem_res.semantic_similarity_score >= 0.60:
                concepts = (
                    f" Shared concepts: {', '.join(sem_res.common_concepts)}."
                    if sem_res.common_concepts
                    else ""
                )
                positive.append(
                    f"Description similarity is {rating.lower()} ({sem_res.semantic_similarity_score:.2f}).{concepts}"
                )
            elif sem_res.semantic_similarity_score < 0.45:
                conflicting.append(
                    f"Description similarity is low ({sem_res.semantic_similarity_score:.2f})."
                )
            for diff in sem_res.important_differences:
                if "omitted" in diff:
                    unavailable.append(diff)
        else:
            ratings["description_similarity"] = "Unavailable"
            unavailable.append("Semantic description similarity unavailable.")

        # 3. Object discrimination evidence
        disc_res = validated_input.discrimination_result
        if disc_res is not None and disc_res.status == ProcessingStatus.SUCCESS:
            ratings["attribute_compatibility"] = _rate_score(disc_res.compatibility_score)
            if disc_res.common_attributes:
                positive.append(
                    f"Matching attributes: {', '.join(disc_res.common_attributes)}."
                )
            for conflict in disc_res.conflicting_attributes:
                conflicting.append(conflict)
            for miss in disc_res.missing_attributes:
                if miss not in unavailable:
                    unavailable.append(miss)
        else:
            ratings["attribute_compatibility"] = "Unavailable"
            unavailable.append("Structured attribute comparison unavailable.")

        # 4. Journey evidence
        j_score = validated_input.journey_score
        if j_score is not None:
            j_rating = "Likely" if j_score >= 0.65 else ("Possible" if j_score >= 0.45 else "Unlikely")
            ratings["journey_compatibility"] = j_rating
            if j_score >= 0.55:
                positive.append(
                    f"Journey compatibility is {j_rating.lower()} ({j_score:.2f})."
                    + (
                        f" {validated_input.journey_explanation}"
                        if validated_input.journey_explanation
                        else ""
                    )
                )
            else:
                conflicting.append(
                    f"Journey compatibility is weak ({j_score:.2f})."
                )
        else:
            ratings["journey_compatibility"] = "Unavailable"
            unavailable.append("Journey reconstruction data unavailable.")

        # 5. Location & time evidence
        lt = validated_input.location_time
        if lt is not None and lt.location_relation == "unavailable":
            unavailable.insert(
                0,
                "Location evidence unavailable (not treated as mismatch; excluded from location penalty).",
            )
        if lt is not None and lt.score is not None:
            lt_rating = _rate_score(lt.score)
            ratings["location_time_compatibility"] = lt_rating
            if lt.score >= 0.60:
                positive.append(
                    f"Location and time compatibility is {lt_rating.lower()} ({lt.score:.2f}): {lt.explanation}"
                )
            else:
                conflicting.append(
                    f"Location/time alignment is weak ({lt.score:.2f}): {lt.explanation}"
                )
        else:
            ratings["location_time_compatibility"] = "Unavailable"
            unavailable.append("Location and timestamp alignment unavailable.")

        # Build human-readable summary & review recommendation
        tier = validated_input.candidate_tier
        if tier == CandidateTier.STRONG_CANDIDATE and not conflicting:
            recommendation = (
                "Proceed with private ownership verification questions before sharing "
                "handover details. Do not treat match score as proof of ownership."
            )
        elif tier == CandidateTier.MANUAL_REVIEW or conflicting:
            recommendation = (
                "Manual review recommended due to conflicting attributes or partial "
                "evidence; verify private identifying features carefully."
            )
        elif tier == CandidateTier.POSSIBLE_CANDIDATE:
            recommendation = (
                "Candidate merits review and private ownership verification if key "
                "missing details can be confirmed."
            )
        else:
            recommendation = (
                "Low-confidence candidate; keep in archive unless additional evidence "
                "or clearer photographs emerge."
            )

        summary_lines = [
            f"Candidate {validated_input.found_report_id} vs Lost {validated_input.lost_report_id}: "
            f"overall score {validated_input.overall_score:.2f} ({tier.value}), "
            f"evidence coverage {validated_input.evidence_coverage:.0%}.",
        ]
        if positive:
            summary_lines.append("Supporting evidence: " + " | ".join(positive))
        if conflicting:
            summary_lines.append("Conflicting evidence: " + " | ".join(conflicting))
        if unavailable:
            summary_lines.append("Unavailable evidence: " + "; ".join(unavailable[:6]))
        summary_lines.append("Recommendation: " + recommendation)

        return MatchExplanationOutput(
            status=ProcessingStatus.SUCCESS,
            lost_report_id=validated_input.lost_report_id,
            found_report_id=validated_input.found_report_id,
            positive_evidence=positive,
            conflicting_evidence=conflicting,
            unavailable_evidence=unavailable,
            signal_ratings=ratings,
            summary_text="\n".join(summary_lines),
            review_recommendation=recommendation,
        )

    def _error_output(
        self, raw_input: Any, error: FindItError
    ) -> Optional[MatchExplanationOutput]:
        lost_id = ""
        found_id = ""
        if isinstance(raw_input, dict):
            lost_id = str(raw_input.get("lost_report_id", ""))
            found_id = str(raw_input.get("found_report_id", ""))
        elif isinstance(raw_input, MatchExplanationInput):
            lost_id = raw_input.lost_report_id
            found_id = raw_input.found_report_id
        return MatchExplanationOutput(
            status=ProcessingStatus.FAILED,
            lost_report_id=lost_id,
            found_report_id=found_id,
            summary_text=error.message,
            review_recommendation="Manual inspection required because explanation failed.",
            error=self.build_error_response(self.name, error),
        )
