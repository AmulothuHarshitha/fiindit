"""Canonical category normalization and strict compatibility rules for FindIt AI.

Single source of truth shared across Phase 1 agents and Phase 2 backend services so
incompatible item categories (e.g., keys vs bag, phone vs wallet) are rejected
before CLIP/MiniLM scoring, match creation, alerts, verification, or handover.
"""

import re
from typing import Dict, List, Optional, Tuple

_MULTISPACE_RE = re.compile(r"[\s_-]+")

# Ordered most-specific -> least-specific so multi-word phrases match before single words.
_CATEGORY_PHRASES: List[Tuple[str, str, Optional[str]]] = [
    # Bags / Backpacks -> all compatible within broad_category="bag"
    ("laptop backpack", "bag", None),
    ("laptop bag", "bag", None),
    ("school bag", "bag", None),
    ("college bag", "bag", None),
    ("office bag", "bag", None),
    ("travel bag", "bag", None),
    ("gym bag", "bag", None),
    ("duffel bag", "bag", None),
    ("sling bag", "bag", None),
    ("messenger bag", "bag", None),
    ("tote bag", "bag", None),
    ("dark backpack", "bag", None),
    ("handbag", "bag", None),
    ("backpack", "bag", None),
    ("backpacks", "bag", None),
    ("rucksack", "bag", None),
    ("knapsack", "bag", None),
    ("satchel", "bag", None),
    ("briefcase", "bag", None),
    ("suitcase", "bag", None),
    ("luggage", "bag", None),
    ("duffel", "bag", None),
    ("tote", "bag", None),
    ("bag", "bag", None),
    ("bags", "bag", None),
    ("लैपटॉप बैग", "bag", None),
    ("बैग", "bag", None),
    ("ల్యాప్‌టాప్ బ్యాగ్", "bag", None),
    ("బ్యాగ్", "bag", None),
    # Keys -> normalized to "keys"
    ("house keys", "keys", None),
    ("house key", "keys", None),
    ("car keys", "keys", None),
    ("car key", "keys", None),
    ("bike keys", "keys", None),
    ("bike key", "keys", None),
    ("scooter key", "keys", None),
    ("room key", "keys", None),
    ("hostel key", "keys", None),
    ("locker key", "keys", None),
    ("office key", "keys", None),
    ("key ring", "keys", None),
    ("keyring", "keys", None),
    ("key fob", "keys", None),
    ("key set", "keys", None),
    ("keyset", "keys", None),
    ("keys", "keys", None),
    ("key", "keys", None),
    ("chaabi", "keys", None),
    ("chabi", "keys", None),
    ("चाबी", "keys", None),
    ("కీలు", "keys", None),
    # Wallet / Purse -> normalized to "wallet"
    ("leather wallet", "wallet", None),
    ("coin purse", "wallet", None),
    ("money purse", "wallet", None),
    ("card holder", "wallet", None),
    ("cardholder", "wallet", None),
    ("billfold", "wallet", None),
    ("wallets", "wallet", None),
    ("wallet", "wallet", None),
    ("purses", "wallet", None),
    ("purse", "wallet", None),
    ("बटुआ", "wallet", None),
    ("పర్సు", "wallet", None),
    # Water Bottles -> normalized to "bottle"
    ("water bottle", "bottle", None),
    ("waterbottle", "bottle", None),
    ("insulated bottle", "bottle", None),
    ("steel bottle", "bottle", None),
    ("thermos", "bottle", None),
    ("tumbler", "bottle", None),
    ("sipper", "bottle", None),
    ("flask", "bottle", None),
    ("bottles", "bottle", None),
    ("bottle", "bottle", None),
    # Documents & Books -> normalized to "documents"
    ("identity card", "documents", "id_card"),
    ("student id", "documents", "id_card"),
    ("college id", "documents", "id_card"),
    ("driving license", "documents", "id_card"),
    ("driver license", "documents", "id_card"),
    ("pan card", "documents", "id_card"),
    ("id card", "documents", "id_card"),
    ("aadhaar", "documents", "id_card"),
    ("aadhar", "documents", "id_card"),
    ("passport", "documents", "id_card"),
    ("hall ticket", "documents", "id_card"),
    ("marksheet", "documents", None),
    ("certificate", "documents", None),
    ("documents", "documents", None),
    ("document", "documents", None),
    ("docs", "documents", None),
    ("doc", "documents", None),
    ("notebook", "documents", "book"),
    ("notebooks", "documents", "book"),
    ("books", "documents", "book"),
    ("book", "documents", "book"),
    ("diary", "documents", "book"),
    ("folder", "documents", None),
    # Electronics (with subtype discrimination so phone != wallet and phone != laptop)
    ("mobile phone", "electronics", "phone"),
    ("cell phone", "electronics", "phone"),
    ("android phone", "electronics", "phone"),
    ("smartphone", "electronics", "phone"),
    ("iphone", "electronics", "phone"),
    ("cellphone", "electronics", "phone"),
    ("phones", "electronics", "phone"),
    ("phone", "electronics", "phone"),
    ("mobile", "electronics", "phone"),
    ("फोन", "electronics", "phone"),
    ("ఫోన్", "electronics", "phone"),
    ("laptop", "electronics", "laptop"),
    ("laptops", "electronics", "laptop"),
    ("macbook", "electronics", "laptop"),
    ("tablet", "electronics", "tablet"),
    ("tablets", "electronics", "tablet"),
    ("ipad", "electronics", "tablet"),
    ("bluetooth speaker", "electronics", "audio"),
    ("earbuds", "electronics", "audio"),
    ("earbud", "electronics", "audio"),
    ("airpods", "electronics", "audio"),
    ("headphones", "electronics", "audio"),
    ("headphone", "electronics", "audio"),
    ("earphones", "electronics", "audio"),
    ("earphone", "electronics", "audio"),
    ("headset", "electronics", "audio"),
    ("neckband", "electronics", "audio"),
    ("power bank", "electronics", "powerbank"),
    ("powerbank", "electronics", "powerbank"),
    ("charging cable", "electronics", "charger"),
    ("charger", "electronics", "charger"),
    ("adapter", "electronics", "charger"),
    ("pen drive", "electronics", "pendrive"),
    ("pendrive", "electronics", "pendrive"),
    ("flash drive", "electronics", "pendrive"),
    ("hard drive", "electronics", "pendrive"),
    ("usb drive", "electronics", "pendrive"),
    ("camera", "electronics", "camera"),
    ("smartwatch", "accessories", "watch"),
    ("smart watch", "accessories", "watch"),
    ("electronics", "electronics", None),
    ("electronic", "electronics", None),
    ("gadget", "electronics", None),
    ("gadgets", "electronics", None),
    # Accessories
    ("wristwatch", "accessories", "watch"),
    ("wrist watch", "accessories", "watch"),
    ("watches", "accessories", "watch"),
    ("watch", "accessories", "watch"),
    ("sunglasses", "accessories", "glasses"),
    ("eyeglasses", "accessories", "glasses"),
    ("spectacles", "accessories", "glasses"),
    ("glasses", "accessories", "glasses"),
    ("earrings", "accessories", "jewelry"),
    ("earring", "accessories", "jewelry"),
    ("necklace", "accessories", "jewelry"),
    ("bracelet", "accessories", "jewelry"),
    ("bangle", "accessories", "jewelry"),
    ("jewellery", "accessories", "jewelry"),
    ("jewelry", "accessories", "jewelry"),
    ("ring", "accessories", "jewelry"),
    ("umbrellas", "umbrella", None),
    ("umbrella", "umbrella", None),
    ("accessories", "accessories", None),
    ("accessory", "accessories", None),
]

_WORD_BOUNDARY_PATTERNS: List[Tuple[re.Pattern, str, Optional[str]]] = [
    (
        re.compile(
            rf"(?<![\w]){re.escape(phrase)}(?![\w])"
            if phrase.isascii()
            else re.escape(phrase),
            re.IGNORECASE,
        ),
        broad,
        sub,
    )
    for phrase, broad, sub in _CATEGORY_PHRASES
]

_EXACT_CATEGORY_MAP: Dict[str, Tuple[str, Optional[str]]] = {
    phrase: (broad, sub) for phrase, broad, sub in _CATEGORY_PHRASES
}
_EXACT_CATEGORY_MAP.update(
    {
        "other": ("other", None),
        "unknown": ("other", None),
        "keychain": ("keys", None),
        "electronics": ("electronics", None),
        "accessories": ("accessories", None),
    }
)


def _clean_text(val: Optional[str]) -> str:
    return _MULTISPACE_RE.sub(" ", (val or "").strip().lower())


def normalize_category_token(raw: Optional[str]) -> Optional[str]:
    """Normalize a category string or alias to a canonical broad category name."""
    cleaned = _clean_text(raw)
    if not cleaned:
        return None
    if cleaned in _EXACT_CATEGORY_MAP:
        return _EXACT_CATEGORY_MAP[cleaned][0]
    for pattern, broad, _ in _WORD_BOUNDARY_PATTERNS:
        if pattern.search(cleaned):
            return broad
    return cleaned


def _extract_from_text(text: Optional[str]) -> Tuple[Optional[str], Optional[str]]:
    cleaned = _clean_text(text)
    if not cleaned:
        return None, None
    for pattern, broad, sub in _WORD_BOUNDARY_PATTERNS:
        if pattern.search(cleaned):
            return broad, sub
    return None, None


def _extract_matching_subtype(text: Optional[str], broad: str) -> Optional[str]:
    """Refine a subtype from item text ONLY within an already-selected broad category."""
    cleaned = _clean_text(text)
    if not cleaned:
        return None
    for pattern, cand_broad, sub in _WORD_BOUNDARY_PATTERNS:
        if cand_broad == broad and sub is not None and pattern.search(cleaned):
            return sub
    return None


def resolve_item_category(
    category: Optional[str] = None,
    item_type: Optional[str] = None,
    item_name: Optional[str] = None,
    description: Optional[str] = None,
) -> Tuple[Optional[str], Optional[str], str]:
    """Resolve (broad_category, subtype, human_label) from explicit + descriptive fields.

    Explicit concrete categories (e.g., ``bag``) are never overridden by incidental
    accessory text (e.g., ``with a red keychain`` inside a bag's description).
    """
    cleaned_cat = _clean_text(category)
    explicit_broad: Optional[str] = None
    explicit_sub: Optional[str] = None

    if cleaned_cat:
        if cleaned_cat in _EXACT_CATEGORY_MAP:
            explicit_broad, explicit_sub = _EXACT_CATEGORY_MAP[cleaned_cat]
        else:
            explicit_broad, explicit_sub = _extract_from_text(cleaned_cat)
            if explicit_broad is None:
                explicit_broad = cleaned_cat

    if explicit_broad and explicit_broad != "other":
        sub = explicit_sub
        if sub is None:
            for candidate_text in (item_type, item_name, description):
                sub = _extract_matching_subtype(candidate_text, explicit_broad)
                if sub is not None:
                    break
        label = sub or explicit_broad
        return explicit_broad, sub, label

    # Category was None, empty, or "other": inspect item_type -> item_name -> description.
    for candidate_text in (item_type, item_name, description):
        inferred_broad, inferred_sub = _extract_from_text(candidate_text)
        if inferred_broad and inferred_broad != "other":
            return inferred_broad, inferred_sub, (inferred_sub or inferred_broad)

    if explicit_broad == "other":
        return "other", None, "other"
    return None, None, "unspecified"


def are_categories_compatible(
    lost_category: Optional[str] = None,
    found_category: Optional[str] = None,
    *,
    lost_item_type: Optional[str] = None,
    found_item_type: Optional[str] = None,
    lost_name: Optional[str] = None,
    found_name: Optional[str] = None,
    lost_description: Optional[str] = None,
    found_description: Optional[str] = None,
) -> Tuple[bool, str]:
    """Return ``(is_compatible, explanation)`` enforcing strict category rules."""
    lost_broad, lost_sub, lost_label = resolve_item_category(
        category=lost_category,
        item_type=lost_item_type,
        item_name=lost_name,
        description=lost_description,
    )
    found_broad, found_sub, found_label = resolve_item_category(
        category=found_category,
        item_type=found_item_type,
        item_name=found_name,
        description=found_description,
    )

    # Smartwatch/wristwatch may be categorized as either electronics or accessories
    if lost_sub == "watch" and found_sub == "watch":
        return True, "Category compatible: watch."

    if (
        lost_broad
        and found_broad
        and lost_broad != "other"
        and found_broad != "other"
    ):
        if lost_broad != found_broad:
            return (
                False,
                f"Category conflict: lost='{lost_label}' ({lost_broad}) vs found='{found_label}' ({found_broad}).",
            )
        if lost_sub and found_sub and lost_sub != found_sub:
            return (
                False,
                f"Item subtype conflict within '{lost_broad}': lost='{lost_sub}' vs found='{found_sub}'.",
            )
        return True, f"Category compatible: {lost_broad}."

    # Allow genuine uncategorized/"other" fallback when no conflicting concrete category exists on both sides
    return True, "Category compatible (unspecified or generic 'other' on at least one side)."
