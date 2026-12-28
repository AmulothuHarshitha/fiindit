"""Agent 10: Central AI Orchestrator Agent."""

from typing import Any, Dict, List, Optional

from agents.adaptive_search_agent import AdaptiveSearchAgent
from agents.base_agent import BaseAgent
from agents.config import AgentSystemConfig
from agents.image_matching_agent import ImageMatchingAgent
from agents.journey_reconstruction_agent import JourneyReconstructionAgent
from agents.match_explanation_agent import MatchExplanationAgent
from agents.multilingual_agent import MultilingualAgent
from agents.notification_agent import NotificationAgent
from agents.object_discrimination_agent import ObjectDiscriminationAgent
from agents.semantic_matching_agent import SemanticMatchingAgent
from core.category_rules import are_categories_compatible
from core.exceptions import FindItError
from core.scoring import (
    classify_candidate,
    compute_weighted_score,
    evaluate_location_time_compatibility,
)
from core.schemas import (
    AdaptiveSearchInput,
    AdaptiveSearchOutput,
    CandidateMatchResult,
    ItemAttributes,
    ItemReport,
    JourneyReconstructionInput,
    JourneyReconstructionOutput,
    MatchExplanationInput,
    MultilingualInput,
    MultilingualOutput,
    NotificationEvent,
    NotificationInput,
    NotificationType,
    OrchestratorInput,
    OrchestratorOutput,
    ProcessingStatus,
    VerificationStatus,
)


def _merge_attributes(
    explicit: ItemAttributes, extracted: Optional[ItemAttributes]
) -> ItemAttributes:
    """Fill only missing structured attributes from text extraction without overwriting explicit values."""
    if extracted is None:
        return explicit
    return ItemAttributes(
        category=explicit.category or extracted.category,
        item_type=explicit.item_type or extracted.item_type,
        colour=explicit.colour or extracted.colour,
        brand=explicit.brand or extracted.brand,
        pattern=explicit.pattern or extracted.pattern,
        visible_logos=explicit.visible_logos or extracted.visible_logos,
        straps=explicit.straps or extracted.straps,
        accessories=explicit.accessories or extracted.accessories,
        distinctive_marks=explicit.distinctive_marks or extracted.distinctive_marks,
        extra=explicit.extra,
    )


class OrchestratorAgent(BaseAgent[OrchestratorInput, OrchestratorOutput]):
    """Coordinate all Phase 1 FindIt AI agents to produce ranked, explained matches."""

    name = "orchestrator"
    description = (
        "Central intelligence controller coordinating multilingual parsing, visual and "
        "semantic matching, attribute discrimination, journey reconstruction, adaptive "
        "search, explainability, and notification generation."
    )
    input_schema = OrchestratorInput

    def __init__(
        self,
        config: Optional[AgentSystemConfig] = None,
        multilingual_agent: Optional[MultilingualAgent] = None,
        image_agent: Optional[ImageMatchingAgent] = None,
        semantic_agent: Optional[SemanticMatchingAgent] = None,
        discrimination_agent: Optional[ObjectDiscriminationAgent] = None,
        journey_agent: Optional[JourneyReconstructionAgent] = None,
        adaptive_search_agent: Optional[AdaptiveSearchAgent] = None,
        explanation_agent: Optional[MatchExplanationAgent] = None,
        notification_agent: Optional[NotificationAgent] = None,
    ) -> None:
        super().__init__()
        self.config = config or AgentSystemConfig()
        self.multilingual_agent = multilingual_agent or MultilingualAgent()
        self.image_agent = image_agent or ImageMatchingAgent(
            model_config=self.config.models
        )
        self.semantic_agent = semantic_agent or SemanticMatchingAgent(
            model_config=self.config.models
        )
        self.discrimination_agent = discrimination_agent or ObjectDiscriminationAgent()
        self.journey_agent = journey_agent or JourneyReconstructionAgent()
        self.adaptive_search_agent = adaptive_search_agent or AdaptiveSearchAgent(
            config=self.config.adaptive_search
        )
        self.explanation_agent = explanation_agent or MatchExplanationAgent()
        self.notification_agent = notification_agent or NotificationAgent()

    @staticmethod
    def _build_semantic_text(report: ItemReport) -> str:
        name = (report.item_name or "").strip()
        desc = (report.description or "").strip()
        if name and name.lower() not in desc.lower():
            return f"{name}. {desc}".strip(". ") if desc else name
        return desc or name

    def _safe_multilingual(
        self, report: ItemReport, warnings: List[str]
    ) -> Optional[MultilingualOutput]:
        combined_text = self._build_semantic_text(report)
        if not combined_text.strip():
            return None
        try:
            res = self.multilingual_agent.execute(
                MultilingualInput(
                    text=combined_text,
                    language_hint=report.language,
                )
            )
            if res.status == ProcessingStatus.FAILED:
                warnings.append(
                    f"Multilingual processing failed for {report.report_id}: "
                    f"{res.error.error_message if res.error else 'unknown error'}"
                )
                return None
            return res
        except Exception as exc:
            warnings.append(f"Multilingual agent error for {report.report_id}: {exc}")
            return None

    def _run(self, validated_input: OrchestratorInput) -> OrchestratorOutput:
        warnings: List[str] = []
        lost_report = validated_input.lost_report.model_copy(deep=True)

        # Step 2: Multilingual description processing & attribute enrichment
        lost_ml = self._safe_multilingual(lost_report, warnings)
        if lost_ml is not None:
            lost_report.attributes = _merge_attributes(
                lost_report.attributes, lost_ml.extracted_attributes
            )
            if not lost_report.item_category and lost_ml.category:
                lost_report.item_category = lost_ml.category
        elif lost_report.item_category and not lost_report.attributes.category:
            lost_report.attributes.category = lost_report.item_category

        if not validated_input.found_reports:
            return OrchestratorOutput(
                status=ProcessingStatus.SUCCESS,
                lost_report=lost_report,
                multilingual_analysis=lost_ml,
                ranked_matches=[],
                notifications=[],
                warnings=["No found reports supplied for comparison."],
            )

        # Optional Step 2b: Adaptive Search Expansion tracking
        adaptive_result: Optional[AdaptiveSearchOutput] = None
        if validated_input.use_adaptive_search:
            try:
                adaptive_result = self.adaptive_search_agent.execute(
                    AdaptiveSearchInput(
                        lost_report=lost_report,
                        candidate_pool=validated_input.found_reports,
                        routes=validated_input.routes,
                        min_candidates_desired=max(1, len(validated_input.found_reports)),
                    )
                )
                if adaptive_result.status == ProcessingStatus.FAILED:
                    warnings.append(
                        "Adaptive search failed: "
                        + (
                            adaptive_result.error.error_message
                            if adaptive_result.error
                            else "unknown error"
                        )
                    )
            except Exception as exc:
                warnings.append(f"Adaptive search error: {exc}")

        # Order candidate reports: prioritized adaptive search hits first, then remaining reports
        ordered_candidates: List[ItemReport] = []
        seen_ids = set()
        if adaptive_result and adaptive_result.candidate_reports:
            for rep in adaptive_result.candidate_reports:
                if rep.report_id not in seen_ids:
                    seen_ids.add(rep.report_id)
                    ordered_candidates.append(rep)
        for rep in validated_input.found_reports:
            if rep.report_id not in seen_ids:
                seen_ids.add(rep.report_id)
                ordered_candidates.append(rep)

        # Step 6: Reconstruct journey once for the lost report against all found candidates
        journey_result: Optional[JourneyReconstructionOutput] = None
        if lost_report.journey_details:
            try:
                journey_result = self.journey_agent.execute(
                    JourneyReconstructionInput(
                        journey_events=lost_report.journey_details,
                        found_reports=ordered_candidates,
                        routes=validated_input.routes,
                        loss_discovered_at=lost_report.reported_at,
                    )
                )
                if journey_result.status == ProcessingStatus.FAILED:
                    warnings.append(
                        "Journey reconstruction failed: "
                        + (
                            journey_result.error.error_message
                            if journey_result.error
                            else "unknown error"
                        )
                    )
            except Exception as exc:
                warnings.append(f"Journey reconstruction error: {exc}")

        candidate_results: List[CandidateMatchResult] = []

        for raw_found in ordered_candidates:
            found_report = raw_found.model_copy(deep=True)
            found_ml = self._safe_multilingual(found_report, warnings)
            if found_ml is not None:
                found_report.attributes = _merge_attributes(
                    found_report.attributes, found_ml.extracted_attributes
                )
                if not found_report.item_category and found_ml.category:
                    found_report.item_category = found_ml.category
            elif found_report.item_category and not found_report.attributes.category:
                found_report.attributes.category = found_report.item_category

            # Strict category compatibility gate BEFORE image/semantic/location scoring
            cat_ok, cat_reason = are_categories_compatible(
                lost_category=lost_report.item_category or lost_report.attributes.category,
                found_category=found_report.item_category or found_report.attributes.category,
                lost_item_type=lost_report.attributes.item_type,
                found_item_type=found_report.attributes.item_type,
                lost_name=lost_report.item_name,
                found_name=found_report.item_name,
                lost_description=lost_report.description,
                found_description=found_report.description,
            )
            if not cat_ok:
                warnings.append(
                    f"Skipped found report {found_report.report_id} before scoring ({cat_reason})."
                )
                continue

            # Step 3: Visual embeddings / image matching
            image_res = None
            image_score: Optional[float] = None
            try:
                image_res = self.image_agent.execute(
                    {
                        "lost_image_path": lost_report.image_path,
                        "found_image_path": found_report.image_path,
                    }
                )
                if image_res.status == ProcessingStatus.SUCCESS:
                    image_score = image_res.similarity_score
                elif image_res.status == ProcessingStatus.FAILED and image_res.error:
                    warnings.append(
                        f"Image matching unavailable for {found_report.report_id}: "
                        f"{image_res.error.error_message}"
                    )
            except Exception as exc:
                warnings.append(
                    f"Image matching error for {found_report.report_id}: {exc}"
                )

            # Step 4: Semantic similarity
            semantic_res = None
            semantic_score: Optional[float] = None
            try:
                semantic_res = self.semantic_agent.execute(
                    {
                        "lost_description": self._build_semantic_text(lost_report),
                        "found_description": self._build_semantic_text(found_report),
                        "lost_language": lost_report.language,
                        "found_language": found_report.language,
                    }
                )
                if semantic_res.status == ProcessingStatus.SUCCESS:
                    semantic_score = semantic_res.semantic_similarity_score
                elif semantic_res.status == ProcessingStatus.FAILED and semantic_res.error:
                    warnings.append(
                        f"Semantic matching failed for {found_report.report_id}: "
                        f"{semantic_res.error.error_message}"
                    )
            except Exception as exc:
                warnings.append(
                    f"Semantic matching error for {found_report.report_id}: {exc}"
                )

            # Step 5: Object attribute discrimination
            disc_res = None
            attr_score: Optional[float] = None
            conflicts_count = 0
            try:
                disc_res = self.discrimination_agent.execute(
                    {
                        "lost_attributes": lost_report.attributes.model_dump(),
                        "found_attributes": found_report.attributes.model_dump(),
                        "visual_similarity_score": image_score,
                    }
                )
                if disc_res.status == ProcessingStatus.SUCCESS:
                    attr_score = disc_res.compatibility_score
                    conflicts_count = len(disc_res.conflicting_attributes)
            except Exception as exc:
                warnings.append(
                    f"Object discrimination error for {found_report.report_id}: {exc}"
                )

            # Journey signal
            journey_score: Optional[float] = None
            if (
                journey_result is not None
                and journey_result.status == ProcessingStatus.SUCCESS
            ):
                journey_score = journey_result.report_journey_scores.get(
                    found_report.report_id
                )

            # Step 7: Location and time compatibility
            loc_time_eval = evaluate_location_time_compatibility(
                lost_report=lost_report,
                found_report=found_report,
                routes=validated_input.routes,
            )

            # Step 8: Combined weighted score with missing-evidence renormalization
            signals: Dict[str, Optional[float]] = {
                "image_similarity": image_score,
                "semantic_similarity": semantic_score,
                "attribute_compatibility": attr_score,
                "journey_compatibility": journey_score,
                "location_time_compatibility": loc_time_eval.score,
            }
            overall_score, breakdown = compute_weighted_score(
                signals=signals,
                weights=self.config.scoring_weights,
            )
            tier = classify_candidate(
                overall_score=overall_score,
                evidence_coverage=breakdown.evidence_coverage,
                conflicting_attributes_count=conflicts_count,
                thresholds=self.config.scoring_thresholds,
            )

            # Step 10: Generate explanation
            explanation_res = None
            try:
                explanation_res = self.explanation_agent.execute(
                    MatchExplanationInput(
                        lost_report_id=lost_report.report_id,
                        found_report_id=found_report.report_id,
                        overall_score=overall_score,
                        candidate_tier=tier,
                        evidence_coverage=breakdown.evidence_coverage,
                        missing_signals=breakdown.missing_signals,
                        image_result=image_res,
                        semantic_result=semantic_res,
                        discrimination_result=disc_res,
                        journey_score=journey_score,
                        journey_explanation=journey_result.explanation
                        if journey_result
                        else None,
                        location_time=loc_time_eval,
                    )
                )
            except Exception as exc:
                warnings.append(
                    f"Explanation generation error for {found_report.report_id}: {exc}"
                )

            candidate_results.append(
                CandidateMatchResult(
                    rank=0,
                    found_report=found_report,
                    overall_score=overall_score,
                    candidate_tier=tier,
                    signal_breakdown=breakdown,
                    image_result=image_res,
                    semantic_result=semantic_res,
                    discrimination_result=disc_res,
                    location_time=loc_time_eval,
                    explanation=explanation_res,
                    ownership_verification_required=True,
                    ownership_verification_status=VerificationStatus.PENDING,
                )
            )

        # Step 9: Rank potential matches descending by score, then evidence coverage
        candidate_results.sort(
            key=lambda c: (c.overall_score, c.signal_breakdown.evidence_coverage),
            reverse=True,
        )
        for idx, cand in enumerate(candidate_results, start=1):
            cand.rank = idx

        # Step 11: Generate notification events for suitable candidates
        notifications: List[NotificationEvent] = []
        if validated_input.generate_notifications:
            recipient_id = (
                lost_report.reporter_contact_id
                or lost_report.reporter_name
                or lost_report.report_id
            )
            min_score = self.config.scoring_thresholds.notification_min_score
            for cand in candidate_results:
                if cand.overall_score >= min_score:
                    notif_out = self.notification_agent.execute(
                        NotificationInput(
                            notification_type=NotificationType.POTENTIAL_MATCH,
                            recipient_id=recipient_id,
                            recipient_name=lost_report.reporter_name,
                            lost_report_id=lost_report.report_id,
                            found_report_id=cand.found_report.report_id,
                            match_score=cand.overall_score,
                            candidate_tier=cand.candidate_tier,
                            explanation_summary=(
                                cand.explanation.review_recommendation
                                if cand.explanation
                                else None
                            ),
                        )
                    )
                    if notif_out.created and notif_out.event is not None:
                        notifications.append(notif_out.event)

        return OrchestratorOutput(
            status=ProcessingStatus.SUCCESS,
            lost_report=lost_report,
            multilingual_analysis=lost_ml,
            adaptive_search_result=adaptive_result,
            journey_analysis=journey_result,
            ranked_matches=candidate_results,
            notifications=notifications,
            warnings=warnings,
        )

    def _error_output(
        self, raw_input: Any, error: FindItError
    ) -> Optional[OrchestratorOutput]:
        lost_report = None
        if isinstance(raw_input, OrchestratorInput):
            lost_report = raw_input.lost_report
        elif isinstance(raw_input, dict) and "lost_report" in raw_input:
            try:
                lost_report = ItemReport.model_validate(raw_input["lost_report"])
            except Exception:
                lost_report = None

        if lost_report is None:
            return None

        return OrchestratorOutput(
            status=ProcessingStatus.FAILED,
            lost_report=lost_report,
            warnings=[error.message],
            error=self.build_error_response(self.name, error),
        )
