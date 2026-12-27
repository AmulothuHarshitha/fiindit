"""Agent 4: Smart Lost Journey Reconstruction Agent."""

from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

from agents.base_agent import BaseAgent
from core.exceptions import AgentValidationError, FindItError
from core.schemas import (
    ItemReport,
    JourneyEvent,
    JourneyReconstructionInput,
    JourneyReconstructionOutput,
    LossSegmentCandidate,
    ProcessingStatus,
    RouteDefinition,
)


def _norm(text: Optional[str]) -> str:
    return (text or "").strip().lower()


def _locations_match(a: str, b: str) -> bool:
    na, nb = _norm(a), _norm(b)
    if not na or not nb:
        return False
    return na == nb or na in nb or nb in na


class JourneyReconstructionAgent(
    BaseAgent[JourneyReconstructionInput, JourneyReconstructionOutput]
):
    """Reconstruct chronological transit events and score candidate loss segments.

    Uses fictional demonstration route data when provided and never claims live GPS
    tracking or real-time transport feeds.
    """

    name = "journey_reconstruction"
    description = (
        "Validates and sorts visited locations chronologically, identifies possession-to-loss "
        "gaps, checks synthetic route compatibility, and ranks candidate loss segments."
    )
    input_schema = JourneyReconstructionInput

    @staticmethod
    def _sort_events(events: List[JourneyEvent]) -> Tuple[List[JourneyEvent], List[str]]:
        warnings: List[str] = []
        missing_ts_indices = [i for i, e in enumerate(events) if e.timestamp is None]
        if missing_ts_indices:
            warnings.append(
                f"{len(missing_ts_indices)} journey event(s) lack timestamps; "
                "chronological precision is reduced."
            )

        if len(missing_ts_indices) == len(events):
            return list(events), warnings

        # Stable sort: timestamped events ordered chronologically; untimestamped preserve relative placement
        indexed = list(enumerate(events))

        def sort_key(pair: Tuple[int, JourneyEvent]) -> Tuple[int, float, int]:
            idx, ev = pair
            if ev.timestamp is not None:
                return (0, ev.timestamp.timestamp(), idx)
            return (1, 0.0, idx)

        # If mixed, place untimestamped events relative to nearest preceding timestamped event
        if missing_ts_indices and len(missing_ts_indices) < len(events):
            # Sort timestamped events, then re-insert untimestamped ones in order
            timestamped = sorted(
                [(i, e) for i, e in indexed if e.timestamp is not None],
                key=lambda p: (p[1].timestamp.timestamp(), p[0]),  # type: ignore[union-attr]
            )
            result = [e for _, e in timestamped]
            for idx, ev in indexed:
                if ev.timestamp is None:
                    insert_at = min(idx, len(result))
                    result.insert(insert_at, ev)
            return result, warnings

        sorted_pairs = sorted(indexed, key=sort_key)
        return [ev for _, ev in sorted_pairs], warnings

    @staticmethod
    def _validate_sequence(
        sorted_events: List[JourneyEvent], warnings: List[str]
    ) -> bool:
        is_valid = True
        saw_lost = False
        for ev in sorted_events:
            if ev.possession_confirmed is False:
                saw_lost = True
            elif ev.possession_confirmed is True and saw_lost:
                warnings.append(
                    f"Possession confirmed at '{ev.location}' after an earlier event marked "
                    "item missing; timeline order or confirmation notes may be inconsistent."
                )
                is_valid = False
        return is_valid

    @staticmethod
    def _find_matching_routes(
        from_loc: str, to_loc: str, routes: List[RouteDefinition]
    ) -> List[str]:
        matched: List[str] = []
        for route in routes:
            stops = route.stops
            has_from = any(_locations_match(from_loc, s) for s in stops)
            has_to = any(_locations_match(to_loc, s) for s in stops)
            if has_from and has_to:
                matched.append(route.route_name)
                continue
            # Also check explicit adjacent_locations mapping
            for k, neighbors in route.adjacent_locations.items():
                if _locations_match(from_loc, k) and any(
                    _locations_match(to_loc, n) for n in neighbors
                ):
                    matched.append(route.route_name)
                    break
        return matched

    @staticmethod
    def _time_overlap_score(
        seg_start: Optional[datetime],
        seg_end: Optional[datetime],
        found_time: Optional[datetime],
    ) -> float:
        if found_time is None:
            return 0.5
        if seg_start is not None and seg_end is not None:
            if seg_start <= found_time <= seg_end:
                return 1.0
            delta_hours = min(
                abs((found_time - seg_start).total_seconds()),
                abs((found_time - seg_end).total_seconds()),
            ) / 3600.0
            if delta_hours <= 1.0:
                return 0.9
            if delta_hours <= 4.0:
                return 0.7
            if delta_hours <= 24.0:
                return 0.45
            return 0.15
        if seg_start is not None:
            delta_hours = (found_time - seg_start).total_seconds() / 3600.0
            if 0.0 <= delta_hours <= 2.0:
                return 0.85
            if -0.5 <= delta_hours <= 6.0:
                return 0.65
            return 0.25
        return 0.5

    def _run(self, validated_input: JourneyReconstructionInput) -> JourneyReconstructionOutput:
        events = validated_input.journey_events
        if not events:
            return JourneyReconstructionOutput(
                status=ProcessingStatus.SKIPPED,
                is_sequence_valid=False,
                validation_warnings=["No journey events provided."],
                explanation="Journey reconstruction skipped because no visited locations were supplied.",
                error=self.build_error_response(
                    self.name,
                    AgentValidationError("Journey requires at least one location event."),
                ),
            )

        sorted_timeline, warnings = self._sort_events(events)
        is_valid = self._validate_sequence(sorted_timeline, warnings)

        if len(sorted_timeline) == 1:
            warnings.append("Incomplete journey: only a single location was provided.")

        # Locate last confirmed possession event
        last_confirmed_idx: Optional[int] = None
        for idx, ev in enumerate(sorted_timeline):
            if ev.possession_confirmed is True:
                last_confirmed_idx = idx

        last_conf_loc = (
            sorted_timeline[last_confirmed_idx].location
            if last_confirmed_idx is not None
            else None
        )
        last_conf_time = (
            sorted_timeline[last_confirmed_idx].timestamp
            if last_confirmed_idx is not None
            else None
        )

        # Build candidate loss segments between consecutive stops (or single stop)
        segments: List[LossSegmentCandidate] = []
        report_scores: Dict[str, float] = {
            r.report_id: 0.0 for r in validated_input.found_reports
        }

        if len(sorted_timeline) == 1:
            only = sorted_timeline[0]
            matching_ids: List[str] = []
            for rep in validated_input.found_reports:
                if rep.location and _locations_match(only.location, rep.location):
                    matching_ids.append(rep.report_id)
                    report_scores[rep.report_id] = max(report_scores[rep.report_id], 0.7)
            segments.append(
                LossSegmentCandidate(
                    from_location=only.location,
                    to_location=only.location,
                    start_time=only.timestamp,
                    end_time=validated_input.loss_discovered_at,
                    transport_mode=only.transport_mode,
                    likelihood_score=0.55 if not matching_ids else 0.75,
                    matching_found_report_ids=matching_ids,
                    route_matches=[],
                    explanation=(
                        f"Only one stop ('{only.location}') was reported; without further stops, "
                        "the exact loss point remains uncertain."
                    ),
                )
            )
        else:
            start_seg_idx = last_confirmed_idx if last_confirmed_idx is not None else 0
            if last_confirmed_idx is None:
                warnings.append(
                    "No stop was explicitly marked with confirmed possession; "
                    "evaluating all consecutive journey segments."
                )

            for idx in range(len(sorted_timeline) - 1):
                ev_a = sorted_timeline[idx]
                ev_b = sorted_timeline[idx + 1]
                after_confirmed = idx >= start_seg_idx

                route_matches = self._find_matching_routes(
                    ev_a.location, ev_b.location, validated_input.routes
                )
                matched_reports: List[str] = []
                seg_report_boost = 0.0

                for rep in validated_input.found_reports:
                    rep_loc = rep.location or ""
                    loc_hit = _locations_match(rep_loc, ev_a.location) or _locations_match(
                        rep_loc, ev_b.location
                    )
                    if not loc_hit and route_matches:
                        # Check if found report is on the same matched route
                        for route in validated_input.routes:
                            if route.route_name in route_matches and any(
                                _locations_match(rep_loc, s) for s in route.stops
                            ):
                                loc_hit = True
                                break

                    if loc_hit:
                        t_score = self._time_overlap_score(
                            ev_a.timestamp, ev_b.timestamp, rep.reported_at
                        )
                        # Exact destination stop or confirmed post-possession segment gets higher score
                        base_rep_score = (0.55 if after_confirmed else 0.30) + 0.35 * t_score
                        if route_matches:
                            base_rep_score = min(1.0, base_rep_score + 0.10)
                        base_rep_score = round(min(1.0, base_rep_score), 4)
                        report_scores[rep.report_id] = max(
                            report_scores[rep.report_id], base_rep_score
                        )
                        if t_score >= 0.45:
                            matched_reports.append(rep.report_id)
                            seg_report_boost = max(seg_report_boost, 0.25 * t_score)

                base_likelihood = 0.55 if after_confirmed else 0.20
                if idx == start_seg_idx and last_confirmed_idx is not None:
                    base_likelihood += 0.15
                if route_matches:
                    base_likelihood += 0.10
                likelihood = round(min(1.0, base_likelihood + seg_report_boost), 4)

                reason_parts: List[str] = []
                if after_confirmed and last_confirmed_idx is not None:
                    reason_parts.append(
                        f"Occurs after last confirmed possession at '{last_conf_loc}'"
                    )
                else:
                    reason_parts.append("Segment evaluated without prior confirmed possession gap")
                if route_matches:
                    reason_parts.append(
                        f"matches synthetic route(s): {', '.join(route_matches)}"
                    )
                if matched_reports:
                    reason_parts.append(
                        f"aligns with found report(s): {', '.join(matched_reports)}"
                    )
                else:
                    reason_parts.append("no direct found-report overlap yet")

                segments.append(
                    LossSegmentCandidate(
                        from_location=ev_a.location,
                        to_location=ev_b.location,
                        start_time=ev_a.timestamp,
                        end_time=ev_b.timestamp,
                        transport_mode=ev_b.transport_mode or ev_a.transport_mode,
                        likelihood_score=likelihood,
                        matching_found_report_ids=matched_reports,
                        route_matches=route_matches,
                        explanation="; ".join(reason_parts) + ".",
                    )
                )

            segments.sort(key=lambda s: s.likelihood_score, reverse=True)

        # Assign low baseline to found reports that weren't directly on a segment but share a route
        for rep in validated_input.found_reports:
            if report_scores.get(rep.report_id, 0.0) == 0.0 and rep.location:
                for ev in sorted_timeline:
                    if self._find_matching_routes(ev.location, rep.location, validated_input.routes):
                        t_score = self._time_overlap_score(
                            ev.timestamp, validated_input.loss_discovered_at, rep.reported_at
                        )
                        report_scores[rep.report_id] = max(
                            report_scores[rep.report_id], round(0.45 * t_score + 0.15, 4)
                        )

        top_seg = segments[0] if segments else None
        summary = (
            f"Reconstructed {len(sorted_timeline)} journey event(s) into {len(segments)} "
            f"candidate segment(s). "
            + (
                f"Highest-ranked segment: {top_seg.from_location} -> {top_seg.to_location} "
                f"(likelihood {top_seg.likelihood_score:.2f})."
                if top_seg
                else ""
            )
        )

        return JourneyReconstructionOutput(
            status=ProcessingStatus.SUCCESS,
            sorted_timeline=sorted_timeline,
            is_sequence_valid=is_valid,
            validation_warnings=warnings,
            last_confirmed_possession_location=last_conf_loc,
            last_confirmed_possession_time=last_conf_time,
            candidate_loss_segments=segments,
            report_journey_scores=report_scores,
            explanation=summary.strip(),
        )

    def _error_output(
        self, raw_input: Any, error: FindItError
    ) -> Optional[JourneyReconstructionOutput]:
        return JourneyReconstructionOutput(
            status=ProcessingStatus.FAILED,
            is_sequence_valid=False,
            error=self.build_error_response(self.name, error),
        )
