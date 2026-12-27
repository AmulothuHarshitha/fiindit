"""BaseAgent contract and execution wrapper for all FindIt AI agents."""

from abc import ABC, abstractmethod
from typing import Any, Generic, Optional, Type, TypeVar, Union
from pydantic import BaseModel, ValidationError

from core.exceptions import AgentExecutionError, AgentValidationError, FindItError
from core.logger import get_logger
from core.schemas import AgentErrorResponse

InputT = TypeVar("InputT", bound=BaseModel)
OutputT = TypeVar("OutputT", bound=BaseModel)


class BaseAgent(ABC, Generic[InputT, OutputT]):
    """Abstract base class enforcing validation, logging, and structured contracts."""

    name: str = "base_agent"
    description: str = "Abstract FindIt AI agent."
    input_schema: Type[InputT]

    def __init__(self, name: Optional[str] = None, description: Optional[str] = None) -> None:
        if name:
            self.name = name
        if description:
            self.description = description
        self.logger = get_logger(f"findit.agents.{self.name}")

    def validate_input(self, raw_input: Union[InputT, dict]) -> InputT:
        """Validate raw dictionary or Pydantic model against `input_schema`."""
        if isinstance(raw_input, self.input_schema):
            return raw_input
        if isinstance(raw_input, BaseModel):
            raw_input = raw_input.model_dump()
        if not isinstance(raw_input, dict):
            raise AgentValidationError(
                f"{self.name} expected {self.input_schema.__name__} or dict, got {type(raw_input).__name__}."
            )
        try:
            return self.input_schema.model_validate(raw_input)
        except ValidationError as exc:
            raise AgentValidationError(
                f"Input validation failed for {self.name}: {exc}",
                details={"errors": exc.errors()},
            ) from exc

    def execute(self, raw_input: Union[InputT, dict]) -> OutputT:
        """Validate input, invoke `_run`, and return a structured output or raise/handle error."""
        self.logger.debug("Executing agent '%s'", self.name)
        try:
            validated = self.validate_input(raw_input)
            result = self._run(validated)
            self.logger.debug("Agent '%s' completed successfully", self.name)
            return result
        except FindItError as exc:
            self.logger.warning("Agent '%s' handled error [%s]: %s", self.name, exc.code, exc.message)
            fallback = self._error_output(raw_input, exc)
            if fallback is not None:
                return fallback
            raise
        except Exception as exc:  # pragma: no cover - defensive guard
            wrapped = AgentExecutionError(
                f"Unexpected error in {self.name}: {exc}",
                details={"exception_type": type(exc).__name__},
            )
            self.logger.exception("Agent '%s' failed unexpectedly", self.name)
            fallback = self._error_output(raw_input, wrapped)
            if fallback is not None:
                return fallback
            raise wrapped from exc

    @abstractmethod
    def _run(self, validated_input: InputT) -> OutputT:
        """Core single-responsibility execution implemented by subclasses."""

    def _error_output(self, raw_input: Any, error: FindItError) -> Optional[OutputT]:
        """Override in subclasses to return a structured failed OutputT instead of raising."""
        return None

    @staticmethod
    def build_error_response(agent_name: str, error: FindItError) -> AgentErrorResponse:
        return AgentErrorResponse(
            agent=agent_name,
            error_code=error.code,
            error_message=error.message,
            details=error.details,
        )
