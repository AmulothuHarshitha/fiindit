"""Scoring engine, dynamic missing-evidence renormalization, and location/time math."""

import math
from typing import Dict, List, Optional, Tuple
from pydantic import BaseModel, Field

from core.exceptions import ConfigurationError
from core.schemas import (
    CandidateTier,
    ItemReport,
    LocationTimeEvaluation,
    RouteDefinition,
    SignalBreakdown,
)


class ScoringWeights(BaseModel):
    """Configurable weights for multi-signal match aggregation."""

    image_similarity: float = Field(default=0.30, ge=0.0, le=1.0)
    semantic_similarity: float = Field(default=0.25, ge=0.0, le=1.0)
    attribute_compatibility: float = Field(default=0.15, ge=0.0, le=1.0)
    journey_compatibility: float = Field(default=0.15, ge=0.0, le=1.0)
    location_time_compatibility: float = Field(default=0.15, ge=0.0, le=1.0)

    def as_dict(self) -> Dict[str, float]:
        return {
            "image_similarity": self.image_similarity,
            "semantic_similarity": self.semantic_similarity,
            "attribute_compatibility": self.attribute_compatibility,
            "journey_compatibility": self.journey_compatibility,
            "location_time_compatibility": self.location_time_compatibility,
        }

    def validate_positive(self) -> None:
        total = sum(self.as_dict().values())
        if total <= 0:
            raise ConfigurationError("At least one scoring weight must be greater than zero.")


class ScoringThresholds(BaseModel):
    """Configurable candidate classification thresholds."""

    strong_candidate: float = Field(default=0.75, ge=0.0, le=1.0)
    possible_candidate: float = Field(default=0.55, ge=0.0, le=1.0)
    weak_candidate: float = Field(default=0.35, ge=0.0, le=1.0)
    manual_review_min_coverage: float = Field(default=0.40, ge=0.0, le=1.0)
    notification_min_score: float = Field(default=0.55, ge=0.0, le=1.0)


def clamp01(value: float) -> float:
    """Clamp any float into [0.0, 1.0]."""
    return max(0.0, min(1.0, float(value)))


def compute_weighted_score(
    signals: Dict[str, Optional[float]],
    weights: ScoringWeights,
) -> Tuple[float, SignalBreakdown]:
    """Combine available signals without penalizing unavailable signals as zero."""
    weights.validate_positive()
    weight_map = weights.as_dict()
    total_configured_weight = sum(weight_map.values())

    available_signals: List[str] = []
    missing_signals: List[str] = []
    available_weight_sum = 0.0

    for name, configured_weight in weight_map.items():
        val = signals.get(name)
        if val is not None and configured_weight > 0.0:
            available_signals.append(name)
            available_weight_sum += configured_weight
        else:
            missing_signals.append(name)

    effective_weights: Dict[str, float] = {}
    weighted_sum = 0.0
    if available_weight_sum > 0.0:
        for name in available_signals:
            eff_w = weight_map[name] / available_weight_sum
            effective_weights[name] = round(eff_w, 4)
            weighted_sum += clamp01(signals[name] or 0.0) * eff_w

    overall_score = round(clamp01(weighted_sum), 4)
    evidence_coverage = round(
        clamp01(available_weight_sum / total_configured_weight), 4
    )

    breakdown = SignalBreakdown(
        image_similarity=round(clamp01(signals["image_similarity"]), 4)
        if signals.get("image_similarity") is not None
        else None,
        semantic_similarity=round(clamp01(signals["semantic_similarity"]), 4)
        if signals.get("semantic_similarity") is not None
        else None,
        attribute_compatibility=round(clamp01(signals["attribute_compatibility"]), 4)
        if signals.get("attribute_compatibility") is not None
        else None,
        journey_compatibility=round(clamp01(signals["journey_compatibility"]), 4)
        if signals.get("journey_compatibility") is not None
        else None,
        location_time_compatibility=round(
            clamp01(signals["location_time_compatibility"]), 4
        )
        if signals.get("location_time_compatibility") is not None
        else None,
        available_signals=available_signals,
        missing_signals=missing_signals,
        effective_weights=effective_weights,
        evidence_coverage=evidence_coverage,
    )
    return overall_score, breakdown


def classify_candidate(
    overall_score: float,
    evidence_coverage: float,
    conflicting_attributes_count: int,
    thresholds: ScoringThresholds,
) -> CandidateTier:
    """Classify a candidate match into a decision tier."""
    if conflicting_attributes_count > 0 and overall_score >= thresholds.weak_candidate:
        return CandidateTier.MANUAL_REVIEW
    if (
        overall_score >= thresholds.possible_candidate
        and evidence_coverage < thresholds.manual_review_min_coverage
    ):
        return CandidateTier.MANUAL_REVIEW
    if overall_score >= thresholds.strong_candidate:
        return CandidateTier.STRONG_CANDIDATE
    if overall_score >= thresholds.possible_candidate:
        return CandidateTier.POSSIBLE_CANDIDATE
    if overall_score >= thresholds.weak_candidate:
        return CandidateTier.WEAK_CANDIDATE
    return CandidateTier.WEAK_CANDIDATE


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Compute great-circle distance in kilometers between two coordinates."""
    radius_km = 6371.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)
    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return radius_km * c


def _normalize_loc(name: Optional[str]) -> str:
    return (name or "").strip().lower()


def _locations_connected_on_routes(
    loc_a: str, loc_b: str, routes: List[RouteDefinition]
) -> Tuple[bool, Optional[int]]:
    """Check if two location names appear on the same route and return stop hop distance."""
    a_norm = _normalize_loc(loc_a)
    b_norm = _normalize_loc(loc_b)
    if not a_norm or not b_norm:
        return False, None

    best_hops: Optional[int] = None
    for route in routes:
        norm_stops = [_normalize_loc(s) for s in route.stops]
        idx_a = [i for i, s in enumerate(norm_stops) if a_norm in s or s in a_norm]
        idx_b = [i for i, s in enumerate(norm_stops) if b_norm in s or s in b_norm]
        if idx_a and idx_b:
            for ia in idx_a:
                for ib in idx_b:
                    hops = abs(ia - ib)
                    if best_hops is None or hops < best_hops:
                        best_hops = hops
        for key, neighbors in route.adjacent_locations.items():
            key_n = _normalize_loc(key)
            neigh_n = [_normalize_loc(n) for n in neighbors]
            if (a_norm in key_n or key_n in a_norm) and any(
                b_norm in n or n in b_norm for n in neigh_n
            ):
                best_hops = 1 if best_hops is None else min(best_hops, 1)
    return (best_hops is not None), best_hops


def evaluate_location_time_compatibility(
    lost_report: ItemReport,
    found_report: ItemReport,
    routes: Optional[List[RouteDefinition]] = None,
) -> LocationTimeEvaluation:
    """Evaluate spatial and temporal compatibility without fabricating data."""
    routes = routes or []
    distance_km: Optional[float] = None
    loc_score: Optional[float] = None
    loc_relation = "unavailable"

    if (
        lost_report.latitude is not None
        and lost_report.longitude is not None
        and found_report.latitude is not None
        and found_report.longitude is not None
    ):
        distance_km = round(
            haversine_km(
                lost_report.latitude,
                lost_report.longitude,
                found_report.latitude,
                found_report.longitude,
            ),
            3,
        )
        if distance_km <= 0.5:
            loc_score = 1.0
            loc_relation = "same_or_immediate_vicinity"
        elif distance_km <= 3.0:
            loc_score = 0.85
            loc_relation = "nearby_area"
        elif distance_km <= 8.0:
            loc_score = 0.65
            loc_relation = "same_transit_corridor"
        elif distance_km <= 20.0:
            loc_score = 0.35
            loc_relation = "distant_same_city"
        else:
            loc_score = 0.05
            loc_relation = "unrelated_distant_location"

    connected, hops = _locations_connected_on_routes(
        lost_report.location or "", found_report.location or "", routes
    )
    if connected:
        route_loc_score = 0.95 if (hops or 0) <= 1 else max(0.65, 1.0 - 0.1 * (hops or 0))
        if loc_score is None:
            loc_score = route_loc_score
            loc_relation = "connected_route_stop"
        else:
            loc_score = max(loc_score, round((loc_score + route_loc_score) / 2.0, 4))
            loc_relation = f"{loc_relation}_and_route_connected"
    elif loc_score is None and lost_report.location and found_report.location:
        l_norm = _normalize_loc(lost_report.location)
        f_norm = _normalize_loc(found_report.location)
        if l_norm == f_norm or l_norm in f_norm or f_norm in l_norm:
            loc_score = 0.95
            loc_relation = "exact_location_match"
        elif (
            lost_report.location_category
            and found_report.location_category
            and _normalize_loc(lost_report.location_category)
            == _normalize_loc(found_report.location_category)
        ):
            loc_score = 0.55
            loc_relation = "same_location_category"
        else:
            loc_score = 0.25
            loc_relation = "unconnected_named_locations"
    elif (
        loc_score is None
        and lost_report.location_category
        and found_report.location_category
    ):
        if _normalize_loc(lost_report.location_category) == _normalize_loc(
            found_report.location_category
        ):
            loc_score = 0.55
            loc_relation = "same_location_category"
        else:
            loc_score = 0.25
            loc_relation = "different_location_categories"

    time_delta_hours: Optional[float] = None
    time_score: Optional[float] = None
    time_relation = "unavailable"

    if lost_report.reported_at is not None and found_report.reported_at is not None:
        delta_sec = (found_report.reported_at - lost_report.reported_at).total_seconds()
        time_delta_hours = round(delta_sec / 3600.0, 2)
        if time_delta_hours < -2.0:
            # Found well before reported loss time: unlikely unless timestamps are approximate.
            time_score = 0.15
            time_relation = "found_before_reported_loss"
        elif -2.0 <= time_delta_hours <= 2.0:
            time_score = 0.95
            time_relation = "immediate_time_window"
        elif time_delta_hours <= 6.0:
            time_score = 0.85
            time_relation = "same_day_short_window"
        elif time_delta_hours <= 24.0:
            time_score = 0.65
            time_relation = "same_day_extended_window"
        elif time_delta_hours <= 72.0:
            time_score = 0.35
            time_relation = "multi_day_delay"
        else:
            time_score = 0.12
            time_relation = "several_days_apart"

    parts: List[float] = []
    if loc_score is not None:
        parts.append(loc_score)
    if time_score is not None:
        parts.append(time_score)

    combined = round(sum(parts) / len(parts), 4) if parts else None
    explanation = (
        f"Location relation: {loc_relation}"
        + (f" ({distance_km} km)" if distance_km is not None else "")
        + f"; Time relation: {time_relation}"
        + (f" ({time_delta_hours}h delta)" if time_delta_hours is not None else "")
        + "."
    )

    return LocationTimeEvaluation(
        score=combined,
        distance_km=distance_km,
        time_delta_hours=time_delta_hours,
        location_relation=loc_relation,
        time_relation=time_relation,
        explanation=explanation,
    )
