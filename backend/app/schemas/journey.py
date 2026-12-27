"""Journey schemas aligned with Phase 1 JourneyEvent and JourneyReconstructionOutput."""

from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict, Field

from core.schemas import JourneyEvent, LossSegmentCandidate, RouteDefinition


class JourneyCreateRequest(BaseModel):
    item_id: int = Field(..., gt=0)
    journey_name: str = Field(..., min_length=2, max_length=150)
    start_location: str = Field(..., min_length=1, max_length=255)
    destination: str = Field(..., min_length=1, max_length=255)
    visited_locations: List[JourneyEvent] = Field(..., min_length=1)
    approximate_times: Dict[str, str] = Field(default_factory=dict)
    route_details: Dict[str, Any] = Field(default_factory=dict)


class JourneyUpdateRequest(BaseModel):
    journey_name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    start_location: Optional[str] = Field(default=None, min_length=1, max_length=255)
    destination: Optional[str] = Field(default=None, min_length=1, max_length=255)
    visited_locations: Optional[List[JourneyEvent]] = None
    approximate_times: Optional[Dict[str, str]] = None
    route_details: Optional[Dict[str, Any]] = None


class JourneyResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    item_id: int
    journey_name: str
    start_location: str
    destination: str
    visited_locations: List[Dict[str, Any]]
    approximate_times: Dict[str, Any]
    route_details: Dict[str, Any]
    created_at: datetime


class JourneyAnalyzeRequest(BaseModel):
    routes: List[RouteDefinition] = Field(default_factory=list)


class JourneyAnalysisResponse(BaseModel):
    journey_id: int
    item_id: int
    is_sequence_valid: bool
    validation_warnings: List[str] = Field(default_factory=list)
    last_confirmed_possession_location: Optional[str] = None
    last_confirmed_possession_time: Optional[datetime] = None
    sorted_timeline: List[JourneyEvent] = Field(default_factory=list)
    candidate_loss_segments: List[LossSegmentCandidate] = Field(default_factory=list)
    report_journey_scores: Dict[str, float] = Field(default_factory=dict)
    explanation: str
