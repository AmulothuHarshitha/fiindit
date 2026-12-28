"""Agent 5: Similar Object Discrimination Agent."""

from typing import Any, Dict, List, Optional, Set, Tuple

from agents.base_agent import BaseAgent
from core.category_rules import are_categories_compatible, normalize_category_token
from core.exceptions import FindItError
from core.schemas import (
    ObjectDiscriminationInput,
    ObjectDiscriminationOutput,
    ProcessingStatus,
)

_EQUIVALENT_COLOURS = {
    frozenset({"black", "dark"}),
    frozenset({"grey", "gray", "silver"}),
    frozenset({"navy", "blue"}),
    frozenset({"tan", "brown"}),
    frozenset({"crimson", "red", "maroon"}),
}


def _norm_str(val: Optional[str]) -> str:
    return (val or "").strip().lower()


def _colours_compatible(c1: str, c2: str) -> Tuple[bool, bool]:
    """Return (is_compatible, is_exact)."""
    if c1 == c2:
        return True, True
    for group in _EQUIVALENT_COLOURS:
        if c1 in group and c2 in group:
            return True, False
    return False, False


def _compare_scalar_field(
    field_name: str,
    lost_val: Optional[str],
    found_val: Optional[str],
    weight: float,
    common: List[str],
    conflicts: List[str],
    missing: List[str],
    breakdown: Dict[str, str],
    lost_item_type: Optional[str] = None,
    found_item_type: Optional[str] = None,
) -> Tuple[float, float]:
    l_n = _norm_str(lost_val)
    f_n = _norm_str(found_val)
    if not l_n and not f_n:
        missing.append(f"{field_name} (unavailable in both reports)")
        breakdown[field_name] = "missing_both"
        return 0.0, 0.0
    if not l_n or not f_n:
        side = "lost" if not l_n else "found"
        missing.append(f"{field_name} (missing from {side} report)")
        breakdown[field_name] = f"missing_{side}"
        return 0.0, 0.0

    if field_name == "category":
        norm_l = normalize_category_token(lost_val) or l_n
        norm_f = normalize_category_token(found_val) or f_n
        compat, _ = are_categories_compatible(
            lost_category=lost_val,
            found_category=found_val,
            lost_item_type=lost_item_type,
            found_item_type=found_item_type,
        )
        if compat:
            if norm_l == norm_f:
                common.append(f"category: {norm_l}")
                breakdown[field_name] = "match"
                return weight, weight
            common.append(f"category: compatible ({lost_val} ~ {found_val})")
            breakdown[field_name] = "compatible"
            return weight * 0.9, weight
        conflicts.append(f"category conflict: lost='{lost_val}' vs found='{found_val}'")
        breakdown[field_name] = "conflict"
        return 0.0, weight

    if field_name == "colour":
        compat, exact = _colours_compatible(l_n, f_n)
        if compat:
            label = f"colour: {l_n}" if exact else f"colour: compatible ({l_n} ~ {f_n})"
            common.append(label)
            breakdown[field_name] = "match" if exact else "compatible"
            return weight * (1.0 if exact else 0.9), weight
        conflicts.append(f"colour conflict: lost='{lost_val}' vs found='{found_val}'")
        breakdown[field_name] = "conflict"
        return 0.0, weight

    if field_name == "item_type":
        if l_n == f_n:
            common.append(f"item_type: {lost_val}")
            breakdown[field_name] = "match"
            return weight, weight
        # Related subtypes (e.g., "laptop bag" vs "backpack", "purse" vs "handbag", or "key" vs "keys")
        l_tokens = set(l_n.split())
        f_tokens = set(f_n.split())
        carry_small_words = {
            "purse",
            "purses",
            "handbag",
            "handbags",
            "clutch",
            "clutches",
            "pouch",
            "pouches",
            "tote",
            "satchel",
            "sling",
            "shoulder",
            "bag",
            "bags",
        }
        bag_words = {
            "bag",
            "bags",
            "backpack",
            "backpacks",
            "pack",
            "rucksack",
            "satchel",
            "handbag",
            "handbags",
            "tote",
            "duffel",
            "briefcase",
            "clutch",
            "pouch",
        }
        key_words = {"key", "keys", "keyring", "keyset", "fob"}
        if (l_tokens & carry_small_words) and (f_tokens & carry_small_words) and are_categories_compatible(
            lost_item_type=lost_val, found_item_type=found_val
        )[0]:
            common.append(f"item_type: compatible carry variants ({lost_val} / {found_val})")
            breakdown[field_name] = "compatible"
            return weight * 0.85, weight
        if (l_tokens & bag_words) and (f_tokens & bag_words):
            common.append(f"item_type: both are bag/backpack variants ({lost_val} / {found_val})")
            breakdown[field_name] = "compatible"
            return weight * 0.85, weight
        if (l_tokens & key_words) and (f_tokens & key_words):
            common.append(f"item_type: both are key variants ({lost_val} / {found_val})")
            breakdown[field_name] = "compatible"
            return weight * 0.9, weight
        if l_tokens & f_tokens:
            common.append(f"item_type: related ({lost_val} / {found_val})")
            breakdown[field_name] = "compatible"
            return weight * 0.75, weight
        conflicts.append(f"item_type conflict: lost='{lost_val}' vs found='{found_val}'")
        breakdown[field_name] = "conflict"
        return 0.0, weight

    if l_n == f_n:
        common.append(f"{field_name}: {lost_val}")
        breakdown[field_name] = "match"
        return weight, weight

    conflicts.append(f"{field_name} conflict: lost='{lost_val}' vs found='{found_val}'")
    breakdown[field_name] = "conflict"
    return 0.0, weight


def _compare_list_field(
    field_name: str,
    lost_items: List[str],
    found_items: List[str],
    weight: float,
    common: List[str],
    conflicts: List[str],
    missing: List[str],
    breakdown: Dict[str, str],
) -> Tuple[float, float]:
    l_set: Set[str] = {_norm_str(x) for x in lost_items if _norm_str(x)}
    f_set: Set[str] = {_norm_str(x) for x in found_items if _norm_str(x)}

    if not l_set and not f_set:
        missing.append(f"{field_name} (unavailable in both reports)")
        breakdown[field_name] = "missing_both"
        return 0.0, 0.0
    if not l_set or not f_set:
        side = "lost" if not l_set else "found"
        missing.append(f"{field_name} (missing from {side} report)")
        breakdown[field_name] = f"missing_{side}"
        return 0.0, 0.0

    overlap = l_set & f_set
    if overlap:
        for item in sorted(overlap):
            common.append(f"{field_name}: {item}")
        # Check whether remaining items explicitly contradict on colour/type (e.g., red keychain vs blue keychain)
        l_only = l_set - overlap
        f_only = f_set - overlap
        if not l_only and not f_only:
            breakdown[field_name] = "match"
            return weight, weight
        # Partial overlap plus unshared items
        ratio = len(overlap) / max(len(l_set | f_set), 1)
        if l_only and f_only:
            conflicts.append(
                f"{field_name} mismatch: lost has {sorted(l_only)} vs found has {sorted(f_only)}"
            )
            breakdown[field_name] = "partial_conflict"
            return weight * max(0.25, ratio * 0.6), weight
        breakdown[field_name] = "partial_match"
        return weight * max(0.7, ratio), weight

    # Disjoint non-empty sets
    conflicts.append(
        f"{field_name} conflict: lost={sorted(l_set)} vs found={sorted(f_set)}"
    )
    breakdown[field_name] = "conflict"
    return 0.0, weight


class ObjectDiscriminationAgent(
    BaseAgent[ObjectDiscriminationInput, ObjectDiscriminationOutput]
):
    """Distinguish between visually similar objects using explicit structured attributes."""

    name = "object_discrimination"
    description = (
        "Compares category, colour, brand, pattern, logos, straps, accessories, and "
        "identifying marks to separate look-alike objects without inferring hidden features."
    )
    input_schema = ObjectDiscriminationInput

    _SCALAR_WEIGHTS: Tuple[Tuple[str, float], ...] = (
        ("category", 0.18),
        ("item_type", 0.12),
        ("colour", 0.22),
        ("brand", 0.14),
        ("pattern", 0.08),
        ("straps", 0.08),
    )
    _LIST_WEIGHTS: Tuple[Tuple[str, float], ...] = (
        ("visible_logos", 0.06),
        ("accessories", 0.08),
        ("distinctive_marks", 0.04),
    )

    def _run(self, validated_input: ObjectDiscriminationInput) -> ObjectDiscriminationOutput:
        lost = validated_input.lost_attributes
        found = validated_input.found_attributes

        common: List[str] = []
        conflicts: List[str] = []
        missing: List[str] = []
        breakdown: Dict[str, str] = {}

        earned = 0.0
        possible = 0.0

        for field_name, weight in self._SCALAR_WEIGHTS:
            e, p = _compare_scalar_field(
                field_name=field_name,
                lost_val=getattr(lost, field_name),
                found_val=getattr(found, field_name),
                weight=weight,
                common=common,
                conflicts=conflicts,
                missing=missing,
                breakdown=breakdown,
                lost_item_type=lost.item_type,
                found_item_type=found.item_type,
            )
            earned += e
            possible += p

        for field_name, weight in self._LIST_WEIGHTS:
            e, p = _compare_list_field(
                field_name=field_name,
                lost_items=getattr(lost, field_name),
                found_items=getattr(found, field_name),
                weight=weight,
                common=common,
                conflicts=conflicts,
                missing=missing,
                breakdown=breakdown,
            )
            earned += e
            possible += p

        if possible == 0.0:
            score = 0.5
            explanation = (
                "Insufficient overlapping structured attributes to discriminate objects; "
                "all compared fields were unavailable on one or both sides."
            )
        else:
            raw_score = earned / possible
            # Apply conflict penalty so conflicting distinctive attributes meaningfully separate look-alikes
            if conflicts:
                penalty = min(0.35, 0.15 * len(conflicts))
                raw_score = max(0.0, raw_score - penalty)
            score = round(max(0.0, min(1.0, raw_score)), 4)

            parts = [
                f"Attribute compatibility is {score:.2f} based on {len(common)} matching and "
                f"{len(conflicts)} conflicting attribute(s)."
            ]
            if conflicts:
                parts.append(f"Conflicts detected: {'; '.join(conflicts)}.")
            if (
                validated_input.visual_similarity_score is not None
                and validated_input.visual_similarity_score >= 0.75
                and conflicts
            ):
                parts.append(
                    "Note: Visual similarity is high, but structured attribute conflicts "
                    "indicate these may be two similar-looking items rather than the same object."
                )
            explanation = " ".join(parts)

        return ObjectDiscriminationOutput(
            status=ProcessingStatus.SUCCESS,
            compatibility_score=score,
            common_attributes=common,
            conflicting_attributes=conflicts,
            missing_attributes=missing,
            attribute_breakdown=breakdown,
            explanation=explanation,
        )

    def _error_output(
        self, raw_input: Any, error: FindItError
    ) -> Optional[ObjectDiscriminationOutput]:
        return ObjectDiscriminationOutput(
            status=ProcessingStatus.FAILED,
            compatibility_score=0.0,
            explanation=error.message,
            error=self.build_error_response(self.name, error),
        )
