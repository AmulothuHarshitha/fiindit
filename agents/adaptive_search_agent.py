"""Agent 7: Adaptive Search Expansion Agent."""

from typing import Any, Dict, List, Optional, Set, Tuple

from agents.base_agent import BaseAgent
from agents.config import AdaptiveSearchConfig
from core.category_rules import are_categories_compatible
from core.exceptions import AgentValidationError, FindItError
from core.scoring import haversine_km
from core.schemas import (
    AdaptiveSearchInput,
    AdaptiveSearchOutput,
    ItemReport,
    ProcessingStatus,
    RouteDefinition,
    SearchExpansionStep,
)


def _norm(val: Optional[str]) -> str:
    return (val or "").strip().lower()


def _name_overlap(a: str, b: str) -> bool:
    na, nb = _norm(a), _norm(b)
    if not na or not nb:
        return False
    return na == nb or na in nb or nb in na


class AdaptiveSearchAgent(BaseAgent[AdaptiveSearchInput, AdaptiveSearchOutput]):
    """Progressively expand spatial, route, and temporal search boundaries."""

    name = "adaptive_search"
    description = (
        "Retrieves matching candidate reports from supplied data across configurable "
        "expansion levels, prioritizing connected routes and preventing duplicates."
    )
    input_schema = AdaptiveSearchInput

    def __init__(self, config: Optional[AdaptiveSearchConfig] = None) -> None:
        super().__init__()
        self.config = config or AdaptiveSearchConfig()

    @staticmethod
    def _route_neighbors(
        base_locations: List[str], routes: List[RouteDefinition]
    ) -> Tuple[List[str], List[str]]:
        """Return (adjacent_stops, full_route_stops) derived strictly from provided routes."""
        adjacent: List[str] = []
        corridor: List[str] = []
        adj_seen: Set[str] = set()
        cor_seen: Set[str] = set()

        for route in routes:
            stops = route.stops
            matched_indices: List[int] = []
            for idx, stop in enumerate(stops):
                if any(_name_overlap(base, stop) for base in base_locations):
                    matched_indices.append(idx)

            if matched_indices:
                for idx in matched_indices:
                    for offset in (-1, 1):
                        n_idx = idx + offset
                        if 0 <= n_idx < len(stops):
                            cand = stops[n_idx]
                            if _norm(cand) not in adj_seen:
                                adj_seen.add(_norm(cand))
                                adjacent.append(cand)
                for stop in stops:
                    if _norm(stop) not in cor_seen:
                        cor_seen.add(_norm(stop))
                        corridor.append(stop)

            for key, neighbors in route.adjacent_locations.items():
                if any(_name_overlap(base, key) for base in base_locations):
                    for n in neighbors:
                        if _norm(n) not in adj_seen:
                            adj_seen.add(_norm(n))
                            adjacent.append(n)
                        if _norm(n) not in cor_seen:
                            cor_seen.add(_norm(n))
                            corridor.append(n)

        return adjacent, corridor

    @staticmethod
    def _within_time(
        lost_report: ItemReport, found_report: ItemReport, window_hours: float
    ) -> bool:
        if lost_report.reported_at is None or found_report.reported_at is None:
            return True
        delta_hours = abs(
            (found_report.reported_at - lost_report.reported_at).total_seconds()
        ) / 3600.0
        return delta_hours <= window_hours

    @staticmethod
    def _within_radius(
        lost_report: ItemReport, found_report: ItemReport, radius_km: float
    ) -> Optional[bool]:
        if (
            lost_report.latitude is None
            or lost_report.longitude is None
            or found_report.latitude is None
            or found_report.longitude is None
        ):
            return None
        dist = haversine_km(
            lost_report.latitude,
            lost_report.longitude,
            found_report.latitude,
            found_report.longitude,
        )
        return dist <= radius_km

    def _run(self, validated_input: AdaptiveSearchInput) -> AdaptiveSearchOutput:
        lost = validated_input.lost_report
        base_locations: List[str] = []
        if lost.location:
            base_locations.append(lost.location)
        for ev in lost.journey_details:
            if ev.location and _norm(ev.location) not in {_norm(x) for x in base_locations}:
                base_locations.append(ev.location)

        if not base_locations and (lost.latitude is None or lost.longitude is None):
            raise AgentValidationError(
                "Lost report must specify a location, journey details, or coordinates for search."
            )

        adjacent_stops, corridor_stops = self._route_neighbors(
            base_locations, validated_input.routes
        )

        # Build configurable radius & time schedules starting from input baseline
        radii = [validated_input.initial_radius_km] + [
            max(validated_input.initial_radius_km * (2.5 ** i), r)
            for i, r in enumerate(self.config.radius_levels_km[1:], start=1)
        ]
        times = [validated_input.initial_time_window_hours] + [
            max(validated_input.initial_time_window_hours * (3.0 ** i), t)
            for i, t in enumerate(self.config.time_levels_hours[1:], start=1)
        ]

        seen_ids: Set[str] = set()
        selected_candidates: List[ItemReport] = []
        searched_locations_all: List[str] = []
        searched_loc_keys: Set[str] = set()
        history: List[SearchExpansionStep] = []

        def add_searched_locs(locs: List[str]) -> List[str]:
            added: List[str] = []
            for loc in locs:
                if loc and _norm(loc) not in searched_loc_keys:
                    searched_loc_keys.add(_norm(loc))
                    searched_locations_all.append(loc)
                    added.append(loc)
            return added

        max_levels = min(validated_input.max_levels, len(radii), len(times))
        current_level = 1
        current_radius = radii[0]
        current_time = times[0]
        final_reason = ""

        for level in range(1, max_levels + 1):
            current_level = level
            current_radius = round(radii[level - 1], 2)
            current_time = round(times[level - 1], 2)

            if level == 1:
                level_locs = [lost.location] if lost.location else base_locations[:1]
                reason = (
                    "Initial search around the reported loss location and initial time window."
                )
            elif level == 2:
                level_locs = adjacent_stops or base_locations
                reason = (
                    "Expanded to adjacent stops and nearby transit area because initial "
                    "search yielded insufficient candidates."
                )
            elif level == 3:
                level_locs = corridor_stops or base_locations
                reason = (
                    "Expanded across connected bus routes, journey stops, and extended "
                    "time window to capture items carried onward in transit."
                )
            else:
                # Level 4+: wider geographic radius & time window across all pool locations
                pool_locs = [r.location for r in validated_input.candidate_pool if r.location]
                level_locs = corridor_stops + pool_locs
                reason = (
                    "Expanded to wider nearby public locations and multi-day window because "
                    "route-focused levels remained below target candidate count."
                )

            newly_added_locs = add_searched_locs(level_locs)
            level_new_ids: List[str] = []

            for cand in validated_input.candidate_pool:
                if cand.report_id in seen_ids:
                    continue
                cat_ok, _ = are_categories_compatible(
                    lost_category=lost.item_category or lost.attributes.category,
                    found_category=cand.item_category or cand.attributes.category,
                    lost_item_type=lost.attributes.item_type,
                    found_item_type=cand.attributes.item_type,
                    lost_description=lost.description,
                    found_description=cand.description,
                )
                if not cat_ok:
                    continue
                if not self._within_time(lost, cand, current_time):
                    continue

                geo_ok = self._within_radius(lost, cand, current_radius)
                loc_ok = False
                if cand.location:
                    loc_ok = any(
                        _name_overlap(cand.location, s_loc) for s_loc in searched_locations_all
                    )

                if level < 4:
                    matched = bool(loc_ok or (geo_ok is True))
                else:
                    # Level 4 matches anything within wider radius or wider time window when spatial coords missing
                    matched = bool(loc_ok or (geo_ok is True) or (geo_ok is None))

                if matched:
                    seen_ids.add(cand.report_id)
                    selected_candidates.append(cand)
                    level_new_ids.append(cand.report_id)

            history.append(
                SearchExpansionStep(
                    level=level,
                    radius_km=current_radius,
                    time_window_hours=current_time,
                    locations_searched=newly_added_locs or list(searched_locations_all),
                    new_candidate_ids=level_new_ids,
                    expansion_reason=reason,
                )
            )
            final_reason = reason

            if len(selected_candidates) >= validated_input.min_candidates_desired:
                break

        return AdaptiveSearchOutput(
            status=ProcessingStatus.SUCCESS,
            search_level=current_level,
            radius_km=current_radius,
            time_window_hours=current_time,
            locations_searched=searched_locations_all,
            candidate_reports=selected_candidates,
            expansion_history=history,
            expansion_reason=final_reason,
        )

    def _error_output(
        self, raw_input: Any, error: FindItError
    ) -> Optional[AdaptiveSearchOutput]:
        return AdaptiveSearchOutput(
            status=ProcessingStatus.FAILED,
            search_level=0,
            radius_km=0.0,
            time_window_hours=0.0,
            expansion_reason=error.message,
            error=self.build_error_response(self.name, error),
        )
