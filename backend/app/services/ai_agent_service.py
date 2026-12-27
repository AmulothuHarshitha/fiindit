"""Phase 1 AI Agent integration service with lazy loading, threadpool execution, and safe error handling."""

import importlib.util
from pathlib import Path
from typing import Any, Dict, List, Optional
from starlette.concurrency import run_in_threadpool

from agents.adaptive_search_agent import AdaptiveSearchAgent
from agents.config import AgentSystemConfig, ModelConfig
from agents.image_matching_agent import ImageMatchingAgent, _ClipModelRegistry
from agents.journey_reconstruction_agent import JourneyReconstructionAgent
from agents.match_explanation_agent import MatchExplanationAgent
from agents.multilingual_agent import MultilingualAgent
from agents.notification_agent import NotificationAgent
from agents.object_discrimination_agent import ObjectDiscriminationAgent
from agents.orchestrator_agent import OrchestratorAgent
from agents.ownership_verification_agent import OwnershipVerificationAgent
from agents.semantic_matching_agent import SemanticMatchingAgent, _SentenceModelRegistry
from app.config import Settings, get_settings
from app.utils.exceptions import AppHTTPException
from core.exceptions import FindItError, ModelLoadError
from core.logger import get_logger
from core.schemas import (
    AdaptiveSearchInput,
    AdaptiveSearchOutput,
    JourneyReconstructionInput,
    JourneyReconstructionOutput,
    NotificationInput,
    NotificationOutput,
    OrchestratorInput,
    OrchestratorOutput,
    OwnershipChallengeCreateInput,
    OwnershipVerificationOutput,
    OwnershipVerifyInput,
)

logger = get_logger("findit.backend.ai_agent_service")


class AIAgentService:
    """Thread-safe service managing Phase 1 AI agents for Phase 2 FastAPI routes."""

    def __init__(
        self,
        settings: Optional[Settings] = None,
        orchestrator: Optional[OrchestratorAgent] = None,
        ownership_agent: Optional[OwnershipVerificationAgent] = None,
        has_injected_ml_agents: bool = False,
    ) -> None:
        self.settings = settings or get_settings()
        self.has_injected_ml_agents = has_injected_ml_agents

        local_only = not self.settings.ai_allow_download
        self.agent_config = AgentSystemConfig(
            models=ModelConfig(local_files_only=local_only)
        )

        self.multilingual_agent = MultilingualAgent()
        self.image_agent = ImageMatchingAgent(model_config=self.agent_config.models)
        self.semantic_agent = SemanticMatchingAgent(model_config=self.agent_config.models)
        self.discrimination_agent = ObjectDiscriminationAgent()
        self.journey_agent = JourneyReconstructionAgent()
        self.adaptive_search_agent = AdaptiveSearchAgent(
            config=self.agent_config.adaptive_search
        )
        self.explanation_agent = MatchExplanationAgent()
        self.notification_agent = NotificationAgent()
        self.ownership_agent = ownership_agent or OwnershipVerificationAgent(
            config=self.agent_config.verification
        )

        self.orchestrator = orchestrator or OrchestratorAgent(
            config=self.agent_config,
            multilingual_agent=self.multilingual_agent,
            image_agent=self.image_agent,
            semantic_agent=self.semantic_agent,
            discrimination_agent=self.discrimination_agent,
            journey_agent=self.journey_agent,
            adaptive_search_agent=self.adaptive_search_agent,
            explanation_agent=self.explanation_agent,
            notification_agent=self.notification_agent,
        )
        self._initialized = True

    @property
    def is_initialized(self) -> bool:
        return self._initialized

    def warmup_if_eager(self) -> None:
        """Optionally load models at startup when AI_MODEL_LOADING=eager."""
        if self.settings.ai_model_loading.lower() != "eager":
            logger.info("AI models configured for lazy loading.")
            return
        try:
            self.orchestrator.image_agent._get_model_and_processor()
            self.orchestrator.semantic_agent._get_model()
            logger.info("AI models eagerly loaded at startup.")
        except ModelLoadError as exc:
            logger.warning("Eager AI model warmup failed (app remains up): %s", exc.message)

    def get_model_availability(self) -> Dict[str, bool]:
        """Report whether CLIP and SentenceTransformer weights are ready without downloading."""
        if self.has_injected_ml_agents:
            return {"clip": True, "semantic": True}

        torch_ok = importlib.util.find_spec("torch") is not None
        trans_ok = importlib.util.find_spec("transformers") is not None
        st_ok = importlib.util.find_spec("sentence_transformers") is not None

        clip_ready = False
        if torch_ok and trans_ok:
            if any(
                self.agent_config.models.clip_model_name in k[0]
                for k in _ClipModelRegistry._cache.keys()
            ):
                clip_ready = True
            else:
                try:
                    _ClipModelRegistry.get_or_load(
                        model_name=self.agent_config.models.clip_model_name,
                        device=self.orchestrator.image_agent.device,
                        cache_dir=self.agent_config.models.cache_dir,
                        local_files_only=True,
                    )
                    clip_ready = True
                except ModelLoadError:
                    clip_ready = False

        semantic_ready = False
        if torch_ok and st_ok:
            if any(
                self.agent_config.models.semantic_model_name in k[0]
                for k in _SentenceModelRegistry._cache.keys()
            ):
                semantic_ready = True
            else:
                try:
                    _SentenceModelRegistry.get_or_load(
                        model_name=self.agent_config.models.semantic_model_name,
                        device=self.orchestrator.semantic_agent.device,
                        cache_dir=self.agent_config.models.cache_dir,
                        local_files_only=True,
                    )
                    semantic_ready = True
                except ModelLoadError:
                    semantic_ready = False

        return {"clip": clip_ready, "semantic": semantic_ready}

    def _ensure_matching_models(self, need_clip: bool) -> None:
        if self.has_injected_ml_agents:
            return
        try:
            self.orchestrator.semantic_agent._get_model()
            if need_clip:
                self.orchestrator.image_agent._get_model_and_processor()
        except ModelLoadError as exc:
            raise AppHTTPException(
                status_code=503,
                error_code="AI_MODEL_UNAVAILABLE",
                message=(
                    f"Required AI model is not available locally: {exc.message}. "
                    "Install Phase 1 dependencies (requirements-phase1.txt) and run "
                    "`python scripts/download_models.py` before running AI matching."
                ),
            ) from exc

    async def run_orchestrator(self, payload: OrchestratorInput) -> OrchestratorOutput:
        """Execute Phase 1 OrchestratorAgent off the event loop."""
        need_clip = bool(
            payload.lost_report.image_path
            and any(rep.image_path for rep in payload.found_reports)
        )
        await run_in_threadpool(self._ensure_matching_models, need_clip)
        try:
            # Reset notification deduplication per orchestration search batch so DB stores fresh records cleanly
            self.orchestrator.notification_agent.reset_deduplication()
            result = await run_in_threadpool(self.orchestrator.execute, payload)
        except FindItError as exc:
            if exc.code == "MODEL_LOAD_ERROR":
                raise AppHTTPException(
                    status_code=503,
                    error_code="AI_MODEL_UNAVAILABLE",
                    message=exc.message,
                ) from exc
            raise AppHTTPException(
                status_code=400,
                error_code=exc.code,
                message=exc.message,
            ) from exc

        # If model load failed mid-run for all candidates, surface 503 instead of fake/degraded match
        for cand in result.ranked_matches:
            if (
                cand.semantic_result
                and cand.semantic_result.error
                and cand.semantic_result.error.error_code == "MODEL_LOAD_ERROR"
            ) or (
                cand.image_result
                and cand.image_result.error
                and cand.image_result.error.error_code == "MODEL_LOAD_ERROR"
            ):
                raise AppHTTPException(
                    status_code=503,
                    error_code="AI_MODEL_UNAVAILABLE",
                    message=(
                        "AI matching models could not be loaded. Install Phase 1 ML "
                        "dependencies and run `python scripts/download_models.py`."
                    ),
                )
        return result

    async def run_journey_reconstruction(
        self, payload: JourneyReconstructionInput
    ) -> JourneyReconstructionOutput:
        return await run_in_threadpool(self.journey_agent.execute, payload)

    async def run_adaptive_search(
        self, payload: AdaptiveSearchInput
    ) -> AdaptiveSearchOutput:
        return await run_in_threadpool(self.adaptive_search_agent.execute, payload)

    def create_ownership_challenge(
        self, payload: OwnershipChallengeCreateInput
    ) -> OwnershipVerificationOutput:
        return self.ownership_agent.create_challenge(payload)

    def verify_ownership_answers(
        self, payload: OwnershipVerifyInput
    ) -> OwnershipVerificationOutput:
        return self.ownership_agent.execute(payload)

    def generate_notification_event(
        self, payload: NotificationInput
    ) -> NotificationOutput:
        return self.notification_agent.execute(payload)
