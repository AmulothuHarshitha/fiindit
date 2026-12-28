"""Shared multilingual text normalization, language detection, and attribute extraction."""

import re
import unicodedata
from typing import Dict, List, Optional, Tuple

from core.schemas import ItemAttributes

# Script Unicode ranges
_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
_TELUGU_RE = re.compile(r"[\u0C00-\u0C7F]")

# Romanized Telugu & Hindi markers (non-exhaustive, high-precision cue tokens)
_TELUGU_ROMAN_MARKERS = {
    "naa",
    "poyindi",
    "poyindhi",
    "daaniki",
    "daniki",
    "undi",
    "undhi",
    "lo",
    "nenu",
    "dorikindi",
    "dorikindhi",
    "okka",
    "bagundi",
    "nalla",
    "erupu",
}

_HINDI_ROMAN_MARKERS = {
    "mera",
    "meri",
    "mere",
    "mein",
    "me",
    "kho",
    "gaya",
    "gayi",
    "mila",
    "mili",
    "usmein",
    "usme",
    "wala",
    "wali",
    "kala",
    "kaala",
    "laal",
    "neela",
    "safed",
    "hai",
}

COLOUR_LEXICON: Dict[str, str] = {
    "black": "black",
    "dark": "black",
    "charcoal": "black",
    "kala": "black",
    "kaala": "black",
    "nalla": "black",
    "nallati": "black",
    "काला": "black",
    "काले": "black",
    "నల్ల": "black",
    "నలుపు": "black",
    "red": "red",
    "crimson": "red",
    "maroon": "maroon",
    "laal": "red",
    "lal": "red",
    "erupu": "red",
    "लाल": "red",
    "ఎరుపు": "red",
    "blue": "blue",
    "navy": "blue",
    "neela": "blue",
    "neeli": "blue",
    "नीला": "blue",
    "నీలం": "blue",
    "green": "green",
    "hara": "green",
    "हरा": "green",
    "ఆకుపచ్చ": "green",
    "white": "white",
    "safed": "white",
    "सफेद": "white",
    "తెలుపు": "white",
    "grey": "grey",
    "gray": "grey",
    "silver": "silver",
    "brown": "brown",
    "tan": "brown",
    "yellow": "yellow",
    "orange": "orange",
    "pink": "pink",
    "purple": "purple",
    "gold": "gold",
}

ITEM_TYPE_MAP: List[Tuple[str, str, str]] = [
    ("laptop backpack", "bag", "laptop backpack"),
    ("laptop bag", "bag", "laptop bag"),
    ("backpack", "bag", "backpack"),
    ("rucksack", "bag", "backpack"),
    ("school bag", "bag", "school bag"),
    ("duffel bag", "bag", "duffel bag"),
    ("ladies purse", "bag", "handbag"),
    ("shoulder bag", "bag", "handbag"),
    ("ladies bag", "bag", "handbag"),
    ("handbags", "bag", "handbag"),
    ("handbag", "bag", "handbag"),
    ("tote bag", "bag", "tote bag"),
    ("sling bag", "bag", "sling bag"),
    ("clutch", "bag", "handbag"),
    ("pouch", "bag", "handbag"),
    ("wallet", "wallet", "wallet"),
    ("purses", "wallet", "purse"),
    ("purse", "wallet", "purse"),
    ("laptop", "electronics", "laptop"),
    ("smartphone", "electronics", "phone"),
    ("iphone", "electronics", "phone"),
    ("mobile", "electronics", "phone"),
    ("phone", "electronics", "phone"),
    ("earbuds", "electronics", "earbuds"),
    ("headphones", "electronics", "headphones"),
    ("charger", "electronics", "charger"),
    ("watch", "accessories", "watch"),
    ("smartwatch", "accessories", "smartwatch"),
    ("glasses", "accessories", "glasses"),
    ("spectacles", "accessories", "glasses"),
    ("keys", "keys", "keys"),
    ("keychain", "accessories", "keychain"),
    ("umbrella", "umbrella", "umbrella"),
    ("bottle", "bottle", "water bottle"),
    ("id card", "documents", "id card"),
    ("passport", "documents", "passport"),
    ("bag", "bag", "bag"),
    ("लैपटॉप बैग", "bag", "laptop bag"),
    ("बैग", "bag", "bag"),
    ("बटुआ", "wallet", "wallet"),
    ("फोन", "electronics", "phone"),
    ("ల్యాప్‌టాప్ బ్యాగ్", "bag", "laptop bag"),
    ("బ్యాగ్", "bag", "bag"),
    ("పర్సు", "wallet", "wallet"),
    ("ఫోన్", "electronics", "phone"),
]

BRAND_LEXICON = {
    "dell",
    "hp",
    "lenovo",
    "asus",
    "apple",
    "samsung",
    "sony",
    "wildcraft",
    "skybags",
    "american tourister",
    "samsonite",
    "nike",
    "adidas",
    "puma",
    "fastrack",
    "fossil",
    "titan",
    "boat",
    "oneplus",
    "xiaomi",
    "realme",
    "lenovo",
    "acer",
    "msi",
    "swissgear",
    "targus",
    "decathlon",
    "quechua",
}

ACCESSORY_FEATURE_PATTERNS = [
    r"(?:red|blue|black|green|silver|gold|yellow|pink|small|metal)\s+key\s*chain",
    r"(?:red|blue|black|green|silver|gold|yellow|pink|small|metal)\s+keychain",
    r"(?:red|blue|black|green|small)\s+accessory",
    r"side\s+(?:water[\s-]?)?bottle\s+pocket",
    r"water[\s-]?bottle\s+pocket",
    r"silver\s+logo",
    r"gold\s+logo",
    r"embroidered\s+logo",
    r"scratch\s+near\s+[\w\s]+zipper",
    r"broken\s+zipper",
    r"reflective\s+strip",
    r"luggage\s+tag",
    r"name\s+tag",
    r"sticker[s]?",
    r"ribbon",
    r"badge",
    r"charm",
    r"लाल\s+कीचेन",
    r"ఎరుపు\s+కీచైన్",
]

LOCATION_PATTERNS = [
    r"college\s+bus\s+stop\s*[a-z0-9]?",
    r"bus\s+stop\s*[a-z0-9]?",
    r"college\s+bus",
    r"college\s+campus",
    r"railway\s+station",
    r"metro\s+station",
    r"bus\s+depot",
    r"main\s+gate",
    r"library",
    r"canteen",
    r"cafeteria",
    r"parking\s+lot",
    r"कॉलेज\s+बस",
    r"కాలేజ్\s+బస్సు",
]

TIME_PATTERNS = [
    r"\b\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)\b",
    r"\b(?:morning|afternoon|evening|night|noon|midnight|yesterday|today)\b",
    r"\b\d{1,2}:\d{2}\b",
]


def normalize_text(text: str) -> str:
    """Normalize unicode and collapse redundant whitespace without discarding meaning."""
    normalized = unicodedata.normalize("NFKC", text or "")
    normalized = re.sub(r"\s+", " ", normalized).strip()
    return normalized


def detect_language(text: str, language_hint: Optional[str] = None) -> Tuple[str, Optional[float]]:
    """Detect English, Telugu, or Hindi conservatively without fabricating certainty."""
    if language_hint:
        hint_clean = language_hint.strip().lower()
        hint_map = {
            "en": "English",
            "eng": "English",
            "english": "English",
            "te": "Telugu",
            "tel": "Telugu",
            "telugu": "Telugu",
            "hi": "Hindi",
            "hin": "Hindi",
            "hindi": "Hindi",
        }
        if hint_clean in hint_map:
            return hint_map[hint_clean], 1.0

    cleaned = normalize_text(text)
    if not cleaned:
        return "Unknown", None

    if _TELUGU_RE.search(cleaned):
        return "Telugu", 0.99
    if _DEVANAGARI_RE.search(cleaned):
        return "Hindi", 0.99

    tokens = set(re.findall(r"[a-zA-Z]+", cleaned.lower()))
    telugu_hits = len(tokens & _TELUGU_ROMAN_MARKERS)
    hindi_hits = len(tokens & _HINDI_ROMAN_MARKERS)

    if telugu_hits >= 2 and telugu_hits > hindi_hits:
        return "Telugu", round(min(0.95, 0.65 + 0.08 * telugu_hits), 2)
    if hindi_hits >= 2 and hindi_hits > telugu_hits:
        return "Hindi", round(min(0.95, 0.65 + 0.08 * hindi_hits), 2)

    try:
        from langdetect import DetectorFactory, detect_langs

        DetectorFactory.seed = 0
        langs = detect_langs(cleaned)
        if langs:
            top = langs[0]
            code_map = {"en": "English", "te": "Telugu", "hi": "Hindi"}
            if top.lang in code_map:
                return code_map[top.lang], round(float(top.prob), 2)
            # If langdetect misclassifies Romanized Telugu/Hindi as another Latin language
            if telugu_hits == 1:
                return "Telugu", 0.60
            if hindi_hits == 1:
                return "Hindi", 0.60
            return top.lang, round(float(top.prob), 2)
    except Exception:
        pass

    if telugu_hits == 1:
        return "Telugu", 0.60
    if hindi_hits == 1:
        return "Hindi", 0.60

    if re.search(r"[a-zA-Z]", cleaned):
        return "English", 0.70
    return "Unknown", None


def extract_text_attributes(text: str) -> Tuple[ItemAttributes, List[str], List[str]]:
    """Extract only explicitly evidenced attributes, locations, and time mentions."""
    cleaned = normalize_text(text)
    lowered = cleaned.lower()

    colour: Optional[str] = None
    # Search in cleaned/lowered for colour tokens
    tokens = re.findall(r"[\w\u0900-\u097F\u0C00-\u0C7F]+", lowered)
    for token in tokens:
        if token in COLOUR_LEXICON:
            colour = COLOUR_LEXICON[token]
            break
    if colour is None:
        for key, canonical in COLOUR_LEXICON.items():
            if key in lowered:
                colour = canonical
                break

    category: Optional[str] = None
    item_type: Optional[str] = None
    for phrase, cat, canonical_type in ITEM_TYPE_MAP:
        if phrase in lowered:
            category = cat
            item_type = canonical_type
            break

    brand: Optional[str] = None
    for b in sorted(BRAND_LEXICON, key=len, reverse=True):
        if re.search(rf"\b{re.escape(b)}\b", lowered):
            brand = b.title()
            break

    unique_features: List[str] = []
    for pattern in ACCESSORY_FEATURE_PATTERNS:
        for match in re.finditer(pattern, lowered, flags=re.IGNORECASE):
            feat = normalize_text(match.group(0))
            if feat == "लाल कीचेन":
                feat = "red keychain"
            elif feat == "ఎరుపు కీచైన్":
                feat = "red keychain"
            if feat and feat not in unique_features:
                unique_features.append(feat)

    accessories = [
        f
        for f in unique_features
        if any(k in f for k in ("keychain", "key chain", "accessory", "tag", "charm", "ribbon"))
    ]
    distinctive_marks = [
        f for f in unique_features if f not in accessories
    ]

    location_mentions: List[str] = []
    for pattern in LOCATION_PATTERNS:
        for match in re.finditer(pattern, cleaned, flags=re.IGNORECASE):
            loc = normalize_text(match.group(0))
            if loc and loc.lower() not in {x.lower() for x in location_mentions}:
                location_mentions.append(loc)

    time_mentions: List[str] = []
    for pattern in TIME_PATTERNS:
        for match in re.finditer(pattern, cleaned, flags=re.IGNORECASE):
            t_val = normalize_text(match.group(0))
            if t_val and t_val.lower() not in {x.lower() for x in time_mentions}:
                time_mentions.append(t_val)

    attrs = ItemAttributes(
        category=category,
        item_type=item_type,
        colour=colour,
        brand=brand,
        accessories=accessories,
        distinctive_marks=distinctive_marks,
    )
    return attrs, location_mentions, time_mentions
