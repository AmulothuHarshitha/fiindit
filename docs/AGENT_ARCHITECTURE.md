# FindIt AI – Phase 1 Agent Architecture

## 1. Overview

FindIt AI is an intelligent lost-item investigation, prediction, and recovery network. Phase 1 implements a modular, typed, testable multi-agent system designed for direct Phase 2 FastAPI integration without coupling agents to web frameworks or databases.

## 2. System Architecture Diagram

```mermaid
flowchart TD
    Lost["Lost ItemReport (Pydantic)"] --> Orchestrator["Agent 10: OrchestratorAgent"]
    Found["Candidate Found ItemReports"] --> Orchestrator
    Routes["Synthetic Transport Routes"] --> Orchestrator

    Orchestrator --> ML["Agent 3: MultilingualAgent"]
    Orchestrator --> AS["Agent 7: AdaptiveSearchAgent"]
    Orchestrator --> JR["Agent 4: JourneyReconstructionAgent"]

    subgraph PerCandidate["Per-Candidate Evaluation"]
        IM["Agent 1: ImageMatchingAgent (CLIP)"]
        SM["Agent 2: SemanticMatchingAgent (MiniLM)"]
        OD["Agent 5: ObjectDiscriminationAgent"]
        LT["core/scoring.py (Location & Time)"]
    end

    Orchestrator --> PerCandidate
    PerCandidate --> Score["Dynamic Weighted Scoring & Missing-Signal Renormalization"]
    Score --> Rank["Ranked CandidateMatchResult List"]
    Rank --> Exp["Agent 8: MatchExplanationAgent"]
    Rank --> Notif["Agent 9: NotificationAgent"]

    Rank -.->|"Separate Stage"| OV["Agent 6: OwnershipVerificationAgent"]
```

## 3. Agent Responsibilities

| # | Agent | Module | Single Responsibility |
|---|---|---|---|
| 1 | `ImageMatchingAgent` | `agents/image_matching_agent.py` | Computes L2-normalized CLIP cosine similarity between lost & found photographs. |
| 2 | `SemanticMatchingAgent` | `agents/semantic_matching_agent.py` | Computes multilingual SentenceTransformer cosine similarity across descriptions and extracts common/different concepts. |
| 3 | `MultilingualAgent` | `agents/multilingual_agent.py` | Detects English, Telugu, or Hindi (script + Romanized), normalizes text, and extracts structured attributes while preserving original text. |
| 4 | `JourneyReconstructionAgent` | `agents/journey_reconstruction_agent.py` | Validates and sorts visited locations chronologically, detects possession-to-loss gaps, checks synthetic route compatibility, and scores segments. |
| 5 | `ObjectDiscriminationAgent` | `agents/object_discrimination_agent.py` | Separates look-alike objects by comparing category, colour, brand, pattern, logos, straps, accessories, and distinctive marks. |
| 6 | `OwnershipVerificationAgent` | `agents/ownership_verification_agent.py` | Generates private feature challenges, stores salted PBKDF2-HMAC-SHA256 hashes, enforces attempt limits and expiry, and protects secret answers. |
| 7 | `AdaptiveSearchAgent` | `agents/adaptive_search_agent.py` | Progressively expands spatial, connected-route, and temporal search boundaries without duplicating candidates. |
| 8 | `MatchExplanationAgent` | `agents/match_explanation_agent.py` | Synthesizes supporting, conflicting, and unavailable evidence into deterministic human-readable explanations and review advice. |
| 9 | `NotificationAgent` | `agents/notification_agent.py` | Generates deduplicated `NotificationEvent` objects for potential matches, verification updates, and recovery updates (no external dispatch in Phase 1). |
| 10 | `OrchestratorAgent` | `agents/orchestrator_agent.py` | Coordinates all agents, handles missing signals or subagent failures gracefully, computes normalized candidate scores, ranks matches, and emits notifications. |

## 4. Common Agent Contract (`BaseAgent`)

All agents inherit from `BaseAgent[InputT, OutputT]` in `agents/base_agent.py`:
- **Typed validation:** Every agent validates inputs against a Pydantic `input_schema`.
- **Execution wrapper:** `execute()` validates input, invokes `_run()`, logs activity via `core/logger.py`, and converts `FindItError` exceptions into structured `AgentErrorResponse` outputs where supported.
- **Zero hidden coupling:** Agents do not import or mutate global database state, making them statelessly callable from FastAPI endpoints in Phase 2 (except `OwnershipVerificationAgent` and `NotificationAgent`, whose in-memory session/dedup stores can be backed by Redis/SQL in Phase 2).

## 5. Orchestrator Data Flow & Dynamic Scoring

1. **Multilingual Enrichment:** Descriptions are analyzed by `MultilingualAgent` to fill only missing structured `ItemAttributes`.
2. **Adaptive Search & Journey:** `AdaptiveSearchAgent` identifies search expansion levels and route neighbors; `JourneyReconstructionAgent` evaluates timeline validity and scores candidate stops.
3. **Per-Candidate Signals:** `ImageMatchingAgent`, `SemanticMatchingAgent`, `ObjectDiscriminationAgent`, and `evaluate_location_time_compatibility()` produce normalized `[0.0, 1.0]` scores.
4. **Initial Scoring Weights:**
   - Image similarity: `0.30`
   - Semantic similarity: `0.25`
   - Attribute compatibility: `0.15`
   - Journey compatibility: `0.15`
   - Location & time compatibility: `0.15`
5. **Missing Signal Renormalization:** If a signal is unavailable (e.g., no image or no journey), `core/scoring.py` omits it from the denominator instead of treating it as `0.0`, recalculates effective weights over available signals, and reports exact `evidence_coverage` and `missing_signals`.
6. **Separation of Ownership Verification:** Match ranking never proves ownership. `OwnershipVerificationAgent` runs independently as a gated verification step.
