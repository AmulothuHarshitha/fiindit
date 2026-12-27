# FindIt AI – Agent Input/Output Contracts (Phase 2 Integration Ready)

All contracts are implemented as Pydantic v2 models in `core/schemas.py`. Every agent exposes `agent.execute(input_model_or_dict) -> output_model`.

## 1. Shared Core Models

### `ItemReport`
Used by Phase 2 FastAPI endpoints for lost and found submissions:
- `report_id: str`
- `report_type: "lost" | "found"`
- `reporter_name: Optional[str]`
- `reporter_contact_id: Optional[str]`
- `item_category: Optional[str]`
- `description: str`
- `image_path: Optional[str]`
- `attributes: ItemAttributes`
- `location: Optional[str]`
- `latitude: Optional[float]` (`-90` to `90`)
- `longitude: Optional[float]` (`-180` to `180`)
- `reported_at: Optional[datetime]`
- `journey_details: List[JourneyEvent]`
- `private_features: List[PrivateFeature]` (input-only; never echoed in verification outputs)
- `language: Optional[str]`
- `is_synthetic_demo: bool`

### Standardized Error Contract (`AgentErrorResponse`)
```json
{
  "agent": "image_matching",
  "status": "failed",
  "error_code": "IMAGE_PROCESSING_ERROR",
  "error_message": "Image file not found: '...'",
  "details": {"image_path": "..."}
}
```

---

## 2. Individual Agent Contracts

### Agent 1: `ImageMatchingAgent` (`image_matching`)
- **Input (`ImageMatchingInput`):** `lost_image_path: Optional[str]`, `found_image_path: Optional[str]`
- **Output (`ImageMatchingOutput`):**
  - `status`: `"success" | "skipped" | "failed"`
  - `similarity_score`: `Optional[float]` (`0.0–1.0`)
  - `raw_cosine_similarity`: `Optional[float]` (`-1.0–1.0`)
  - `model`: `str`
  - `device`: `"cpu" | "cuda"`
  - `lost_image_info`, `found_image_info`: `Dict[str, Any]`
  - `limitation_note`: `str`
  - `error`: `Optional[AgentErrorResponse]`

### Agent 2: `SemanticMatchingAgent` (`semantic_matching`)
- **Input (`SemanticMatchingInput`):** `lost_description`, `found_description`, `lost_language`, `found_language`
- **Output (`SemanticMatchingOutput`):**
  - `status`, `semantic_similarity_score` (`0.0–1.0`), `raw_cosine_similarity`, `model`, `device`
  - `detected_languages`: `{"lost": Optional[str], "found": Optional[str]}`
  - `extracted_attributes_lost`, `extracted_attributes_found`: `ItemAttributes`
  - `common_concepts: List[str]`, `important_differences: List[str]`

### Agent 3: `MultilingualAgent` (`multilingual`)
- **Input (`MultilingualInput`):** `text: str`, `source_type: "text" | "speech_transcript"`, `language_hint: Optional[str]`
- **Output (`MultilingualOutput`):**
  - `original_text`, `normalized_text`, `original_language`, `language_confidence`
  - `category`, `colour`, `item_type`, `brand`
  - `unique_features: List[str]`, `location_mentions: List[str]`, `time_mentions: List[str]`
  - `extracted_attributes: ItemAttributes`, `notes: List[str]`

### Agent 4: `JourneyReconstructionAgent` (`journey_reconstruction`)
- **Input (`JourneyReconstructionInput`):** `journey_events`, `found_reports`, `routes`, `loss_discovered_at`
- **Output (`JourneyReconstructionOutput`):**
  - `sorted_timeline: List[JourneyEvent]`
  - `is_sequence_valid: bool`, `validation_warnings: List[str]`
  - `last_confirmed_possession_location`, `last_confirmed_possession_time`
  - `candidate_loss_segments: List[LossSegmentCandidate]`
  - `report_journey_scores: Dict[str, float]`
  - `explanation: str`

### Agent 5: `ObjectDiscriminationAgent` (`object_discrimination`)
- **Input (`ObjectDiscriminationInput`):** `lost_attributes`, `found_attributes`, `visual_similarity_score`
- **Output (`ObjectDiscriminationOutput`):**
  - `compatibility_score: float` (`0.0–1.0`)
  - `common_attributes`, `conflicting_attributes`, `missing_attributes`
  - `attribute_breakdown: Dict[str, str]`, `explanation: str`

### Agent 6: `OwnershipVerificationAgent` (`ownership_verification`)
- **Challenge Creation (`create_challenge(OwnershipChallengeCreateInput)`):**
  - Input: `report_id`, `claimant_id`, `private_features`, `max_attempts`, `ttl_minutes`
  - Output (`OwnershipVerificationOutput`): `session_id`, `verification_status="pending"`, `questions: List[OwnershipQuestionPublic]` (NO answers), `expires_at`, `disclaimer`
- **Answer Verification (`execute(OwnershipVerifyInput)`):**
  - Input: `session_id`, `submitted_answers: Dict[str, str]`
  - Output (`OwnershipVerificationOutput`): `verification_status` (`"verified" | "failed" | "locked" | "expired"`), `matched_questions_count`, `attempts_used`, `attempts_remaining`, `disclaimer`

### Agent 7: `AdaptiveSearchAgent` (`adaptive_search`)
- **Input (`AdaptiveSearchInput`):** `lost_report`, `candidate_pool`, `routes`, `initial_radius_km`, `initial_time_window_hours`, `max_levels`, `min_candidates_desired`
- **Output (`AdaptiveSearchOutput`):** `search_level`, `radius_km`, `time_window_hours`, `locations_searched`, `candidate_reports`, `expansion_history`, `expansion_reason`

### Agent 8: `MatchExplanationAgent` (`match_explanation`)
- **Input (`MatchExplanationInput`):** `lost_report_id`, `found_report_id`, `overall_score`, `candidate_tier`, `evidence_coverage`, `missing_signals`, `image_result`, `semantic_result`, `discrimination_result`, `journey_score`, `location_time`
- **Output (`MatchExplanationOutput`):** `positive_evidence`, `conflicting_evidence`, `unavailable_evidence`, `signal_ratings`, `summary_text`, `review_recommendation`

### Agent 9: `NotificationAgent` (`notification`)
- **Input (`NotificationInput`):** `notification_type`, `recipient_id`, `recipient_name`, `lost_report_id`, `found_report_id`, `match_score`, `candidate_tier`, `explanation_summary`, `verification_status`
- **Output (`NotificationOutput`):** `created: bool`, `duplicate_suppressed: bool`, `event: Optional[NotificationEvent]`, `reason: str`

### Agent 10: `OrchestratorAgent` (`orchestrator`)
- **Input (`OrchestratorInput`):** `lost_report: ItemReport`, `found_reports: List[ItemReport]`, `routes: List[RouteDefinition]`, `use_adaptive_search: bool`, `generate_notifications: bool`
- **Output (`OrchestratorOutput`):**
  - `status`, `lost_report`, `multilingual_analysis`, `adaptive_search_result`, `journey_analysis`
  - `ranked_matches: List[CandidateMatchResult]`
  - `notifications: List[NotificationEvent]`
  - `warnings: List[str]`, `ownership_note: str`
