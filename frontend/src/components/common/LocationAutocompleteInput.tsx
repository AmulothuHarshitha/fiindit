import React, { useEffect, useRef, useState } from "react";
import { AlertCircle, Loader2, MapPin, Search } from "lucide-react";
import { validateRecoveryPointCoordinates } from "./RecoveryPointLocationPickerMap";

export interface NominatimRawResult {
  place_id?: number | string;
  name?: string;
  display_name?: string;
  lat?: string | number;
  lon?: string | number;
  category?: string;
  type?: string;
  address?: Record<string, string | undefined>;
}

export interface LocationSuggestion {
  id: string;
  placeName: string;
  address: string;
  fullLabel: string;
  latitude: number;
  longitude: number;
  osmCategory?: string;
  osmType?: string;
  city?: string;
  district?: string;
  county?: string;
  state?: string;
  country?: string;
}

const MIN_QUERY_LENGTH = 3;
const DEFAULT_DEBOUNCE_MS = 450;

export function formatNominatimSuggestion(
  raw: NominatimRawResult
): LocationSuggestion | null {
  const latRaw = raw.lat !== undefined && raw.lat !== null ? String(raw.lat) : "";
  const lonRaw = raw.lon !== undefined && raw.lon !== null ? String(raw.lon) : "";
  const coordCheck = validateRecoveryPointCoordinates(latRaw, lonRaw);
  if (
    !coordCheck.valid ||
    coordCheck.latitude === undefined ||
    coordCheck.longitude === undefined
  ) {
    return null;
  }

  const displayParts = (raw.display_name || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);

  const explicitName = (raw.name || "").trim();
  const placeName = explicitName || displayParts[0] || "Selected Location";

  let readableAddress = "";
  if (displayParts.length > 0) {
    const remaining =
      displayParts[0].toLowerCase() === placeName.toLowerCase()
        ? displayParts.slice(1)
        : displayParts;
    readableAddress = remaining.join(", ");
  }
  if (!readableAddress && raw.address) {
    readableAddress = [
      raw.address.road,
      raw.address.suburb || raw.address.village || raw.address.town,
      raw.address.city || raw.address.state_district || raw.address.county,
      raw.address.state,
      raw.address.country,
    ]
      .filter(Boolean)
      .join(", ");
  }
  if (!readableAddress) {
    readableAddress = (raw.display_name || placeName).trim();
  }

  const fullLabel =
    raw.display_name?.trim() ||
    (readableAddress && readableAddress !== placeName
      ? `${placeName}, ${readableAddress}`
      : placeName);

  const id = String(
    raw.place_id ?? `${coordCheck.latitude.toFixed(6)},${coordCheck.longitude.toFixed(6)}`
  );

  return {
    id,
    placeName,
    address: readableAddress,
    fullLabel,
    latitude: coordCheck.latitude,
    longitude: coordCheck.longitude,
    osmCategory: raw.category,
    osmType: raw.type,
    city: raw.address?.city || raw.address?.town || raw.address?.village,
    district: raw.address?.state_district,
    county: raw.address?.county,
    state: raw.address?.state,
    country: raw.address?.country,
  };
}

export async function searchOpenStreetMapLocations(
  query: string,
  signal?: AbortSignal
): Promise<LocationSuggestion[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&q=${encodeURIComponent(
    query
  )}`;
  const res = await fetch(url, {
    headers: {
      Accept: "application/json",
    },
    signal,
  });
  if (!res.ok) {
    throw new Error(`Geocoding service responded with status ${res.status}.`);
  }
  const data = (await res.json()) as NominatimRawResult[];
  if (!Array.isArray(data)) {
    return [];
  }
  return data
    .map(formatNominatimSuggestion)
    .filter((item): item is LocationSuggestion => item !== null);
}

interface LocationAutocompleteInputProps {
  value: string;
  onChange: (value: string) => void;
  onSelectSuggestion: (suggestion: LocationSuggestion) => void;
  id?: string;
  required?: boolean;
  ariaLabel?: string;
  placeholder?: string;
  debounceMs?: number;
}

export const LocationAutocompleteInput: React.FC<
  LocationAutocompleteInputProps
> = ({
  value,
  onChange,
  onSelectSuggestion,
  id,
  required = false,
  ariaLabel = "Recovery point location",
  placeholder = "Search place, university, bus stand, landmark, or city...",
  debounceMs = DEFAULT_DEBOUNCE_MS,
}) => {
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const cacheRef = useRef<Map<string, LocationSuggestion[]>>(new Map());

  const cancelPendingSearch = () => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      cancelPendingSearch();
    };
  }, []);

  const executeSearch = async (trimmedQuery: string) => {
    const cacheKey = trimmedQuery.toLowerCase();
    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      setSuggestions(cached);
      setLoading(false);
      setError(null);
      setHasSearched(true);
      setIsOpen(true);
      setActiveIndex(cached.length > 0 ? 0 : -1);
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setLoading(true);
    setError(null);
    setHasSearched(false);
    setIsOpen(true);

    try {
      const results = await searchOpenStreetMapLocations(
        trimmedQuery,
        controller.signal
      );
      if (controller.signal.aborted) return;
      cacheRef.current.set(cacheKey, results);
      setSuggestions(results);
      setHasSearched(true);
      setActiveIndex(results.length > 0 ? 0 : -1);
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === "AbortError")
      ) {
        return;
      }
      setSuggestions([]);
      setHasSearched(true);
      setError(
        "Unable to load OpenStreetMap suggestions right now. You can type the address manually or click on the map."
      );
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  };

  const handleInputChange = (nextVal: string) => {
    onChange(nextVal);
    cancelPendingSearch();

    const trimmed = nextVal.trim();
    if (trimmed.length < MIN_QUERY_LENGTH) {
      setSuggestions([]);
      setLoading(false);
      setError(null);
      setHasSearched(false);
      setIsOpen(false);
      setActiveIndex(-1);
      return;
    }

    setError(null);
    setLoading(true);
    setIsOpen(true);
    debounceTimerRef.current = setTimeout(() => {
      void executeSearch(trimmed);
    }, debounceMs);
  };

  const handlePickSuggestion = (suggestion: LocationSuggestion) => {
    cancelPendingSearch();
    setLoading(false);
    setError(null);
    setHasSearched(false);
    setIsOpen(false);
    setActiveIndex(-1);
    onSelectSuggestion(suggestion);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen) return;
    if (e.key === "Escape") {
      setIsOpen(false);
      return;
    }
    if (suggestions.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) =>
        prev <= 0 ? suggestions.length - 1 : prev - 1
      );
    } else if (e.key === "Enter" && activeIndex >= 0 && suggestions[activeIndex]) {
      e.preventDefault();
      handlePickSuggestion(suggestions[activeIndex]);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          id={id}
          type="text"
          required={required}
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={isOpen}
          aria-autocomplete="list"
          aria-controls="recovery-location-suggestions"
          placeholder={placeholder}
          className="input-field pl-9 pr-9"
          value={value}
          onChange={(e) => handleInputChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            if (suggestions.length > 0 || loading || error) {
              setIsOpen(true);
            }
          }}
        />
        {loading && (
          <Loader2
            aria-label="Searching locations"
            className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[#6D28D9]"
          />
        )}
      </div>

      {isOpen && (
        <div
          id="recovery-location-suggestions"
          role="listbox"
          aria-label="Location suggestions"
          className="absolute z-30 mt-1.5 max-h-64 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg"
        >
          {loading && (
            <div className="flex items-center gap-2 px-3 py-2.5 text-xs text-slate-600">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#6D28D9]" />
              <span>Searching OpenStreetMap locations...</span>
            </div>
          )}

          {!loading && error && (
            <div
              role="alert"
              className="flex items-start gap-2 bg-rose-50 px-3 py-2.5 text-xs text-rose-700"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!loading && !error && hasSearched && suggestions.length === 0 && (
            <div className="px-3 py-2.5 text-xs text-slate-500">
              No matching locations found. Try another place name or click the map.
            </div>
          )}

          {!loading &&
            !error &&
            suggestions.map((sug, idx) => (
              <button
                key={sug.id}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                onClick={() => handlePickSuggestion(sug)}
                className={`flex w-full items-start gap-2.5 border-b border-slate-100 px-3 py-2.5 text-left transition last:border-b-0 ${
                  idx === activeIndex
                    ? "bg-violet-50 text-[#141236]"
                    : "hover:bg-slate-50 text-[#141236]"
                }`}
              >
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#6D28D9]" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-[#141236]">
                    {sug.placeName}
                  </p>
                  <p className="truncate text-[11px] text-slate-500">
                    {sug.address}
                  </p>
                </div>
              </button>
            ))}
        </div>
      )}
    </div>
  );
};
