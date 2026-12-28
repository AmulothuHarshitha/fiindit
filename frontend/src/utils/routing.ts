import {
  formatNominatimSuggestion,
  type LocationSuggestion,
  type NominatimRawResult,
} from "../components/common/LocationAutocompleteInput";
import { validateRecoveryPointCoordinates } from "../components/common/RecoveryPointLocationPickerMap";

export interface RouteEndpoint {
  latitude: number;
  longitude: number;
}

export interface RoadRouteResult {
  status: "ok" | "unavailable";
  coordinates: [number, number][];
  distanceKm: number | null;
  durationMinutes: number | null;
  message?: string;
}

interface OsrmApiResponse {
  code?: string;
  routes?: Array<{
    distance?: number;
    duration?: number;
    geometry?: {
      type?: string;
      coordinates?: Array<[number, number]>;
    };
  }>;
}

const routeCache = new Map<string, RoadRouteResult>();

export interface RecoveryPointGeocodeTarget {
  id?: number | null;
  name?: string | null;
  location?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

export interface RecoveryPointGeocodeResolution {
  status: "saved" | "geocoded" | "ambiguous" | "not_found" | "error";
  latitude: number | null;
  longitude: number | null;
  placeName?: string;
  address?: string;
  osmCategory?: string;
  osmType?: string;
  localityLabel?: string;
  candidates?: LocationSuggestion[];
  requiresAdminConfirmation?: boolean;
  message?: string;
}

const recoveryPointGeocodeCache = new Map<string, RecoveryPointGeocodeResolution>();

export function clearRecoveryPointGeocodeCache(): void {
  recoveryPointGeocodeCache.clear();
}

function cleanRecoveryQueryText(raw?: string | null): string {
  if (!raw) return "";
  return raw
    .replace(/\(?\s*DEMO DATA\s*\)?/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,]+|[\s,]+$/g, "")
    .trim();
}

function expandLocalityTypos(text: string): string {
  return text
    .replace(/\bvadlmudi\b/gi, "Vadlamudi")
    .replace(/\bvijyawada\b|\bvijaywada\b/gi, "Vijayawada")
    .replace(/\bgunturu\b/gi, "Guntur");
}

function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const GENERIC_DESK_WORDS = new Set([
  "main",
  "gate",
  "back",
  "front",
  "side",
  "near",
  "beside",
  "opposite",
  "opp",
  "behind",
  "security",
  "cabin",
  "desk",
  "booth",
  "counter",
  "helpdesk",
  "enquiry",
  "entrance",
  "lobby",
  "office",
  "road",
  "street",
  "and",
  "the",
]);

function extractLocalityTerms(cleanLoc: string): string[] {
  const corrected = expandLocalityTypos(cleanLoc);
  const rawTokens = `${cleanLoc} ${corrected}`
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !GENERIC_DESK_WORDS.has(t));
  return Array.from(new Set(rawTokens));
}

function extractLocalityQueryPhrase(cleanLoc: string): string {
  const corrected = expandLocalityTypos(cleanLoc);
  const parts = corrected
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const nonGateParts = parts.filter((part) => {
    const tokens = part
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
    return tokens.some((t) => !GENERIC_DESK_WORDS.has(t));
  });
  if (nonGateParts.length > 0) {
    return nonGateParts.join(", ");
  }
  const fallbackTokens = corrected
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !GENERIC_DESK_WORDS.has(t.toLowerCase()));
  return fallbackTokens.join(" ");
}

function hasTextMatchForToken(haystack: string, token: string): boolean {
  if (haystack.includes(token)) return true;
  if (token.length >= 5 && haystack.includes(token.slice(0, 4))) return true;
  return false;
}

function isInstitutionConflict(requestedName: string, cand: LocationSuggestion): boolean {
  const reqLow = requestedName.toLowerCase();
  const candHay = `${cand.placeName} ${cand.osmType || ""}`.toLowerCase();
  const asksHigherEd =
    reqLow.includes("university") ||
    reqLow.includes("college") ||
    reqLow.includes("institute");
  if (
    asksHigherEd &&
    (candHay.includes("high school") ||
      candHay.includes("primary school") ||
      candHay.includes("elementary school") ||
      candHay.includes("kindergarten"))
  ) {
    return true;
  }
  return false;
}

function isCandidateLocationConsistent(
  cand: LocationSuggestion,
  cleanName: string,
  localityTerms: string[],
  anchor: LocationSuggestion | null
): boolean {
  if (isInstitutionConflict(cleanName, cand)) {
    return false;
  }

  const candHay = `${cand.placeName} ${cand.address} ${cand.fullLabel} ${cand.city || ""} ${
    cand.district || ""
  } ${cand.county || ""} ${cand.state || ""}`.toLowerCase();

  if (anchor) {
    const distKm = haversineDistanceKm(
      cand.latitude,
      cand.longitude,
      anchor.latitude,
      anchor.longitude
    );
    if (distKm > 35) {
      return false;
    }
    if (
      anchor.state &&
      cand.state &&
      anchor.state.toLowerCase() !== cand.state.toLowerCase()
    ) {
      return false;
    }
    return true;
  }

  // No separate locality anchor resolved: still enforce locality terms when saved address specified a town/city
  if (localityTerms.length > 0) {
    const matchesAnyLocality = localityTerms.some((tok) =>
      hasTextMatchForToken(candHay, tok)
    );
    if (!matchesAnyLocality) {
      return false;
    }
  }

  return true;
}

function scoreCandidateRelevance(
  cand: LocationSuggestion,
  nameTokens: string[],
  localityTerms: string[],
  anchor: LocationSuggestion | null
): number {
  const hay = `${cand.placeName} ${cand.address} ${cand.fullLabel}`.toLowerCase();
  let score = 0;
  for (const tok of nameTokens) {
    if (hasTextMatchForToken(hay, tok)) {
      score += 2;
    }
  }
  for (const locTok of localityTerms) {
    if (hasTextMatchForToken(hay, locTok)) {
      score += 4;
    }
  }
  if (cand.osmCategory === "amenity" && cand.osmType === "university") {
    score += 4;
  } else if (cand.osmType === "college" || cand.osmType === "institute") {
    score += 2;
  }
  if (anchor) {
    const distKm = haversineDistanceKm(
      cand.latitude,
      cand.longitude,
      anchor.latitude,
      anchor.longitude
    );
    if (distKm <= 5) score += 5;
    else if (distKm <= 20) score += 3;
  }
  return score;
}

async function fetchNominatimSuggestions(
  query: string,
  signal?: AbortSignal,
  anchor?: LocationSuggestion | null
): Promise<{ suggestions: LocationSuggestion[]; networkError: boolean }> {
  let url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&q=${encodeURIComponent(
    query
  )}`;
  if (anchor) {
    const padLon = 0.2;
    const padLat = 0.2;
    const viewbox = `${(anchor.longitude - padLon).toFixed(4)},${(
      anchor.latitude + padLat
    ).toFixed(4)},${(anchor.longitude + padLon).toFixed(4)},${(
      anchor.latitude - padLat
    ).toFixed(4)}`;
    url += `&bounded=1&viewbox=${encodeURIComponent(viewbox)}`;
  }

  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal,
    });
    if (!res.ok) {
      return { suggestions: [], networkError: true };
    }
    const rawList = (await res.json()) as NominatimRawResult[];
    if (!Array.isArray(rawList) || rawList.length === 0) {
      return { suggestions: [], networkError: false };
    }
    const suggestions = rawList
      .map(formatNominatimSuggestion)
      .filter((item): item is LocationSuggestion => item !== null);
    return { suggestions, networkError: false };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    return { suggestions: [], networkError: true };
  }
}

/**
 * Resolve usable coordinates for a Recovery Point:
 * - Uses saved database coordinates immediately when valid.
 * - Only if saved coordinates are missing or invalid (e.g., 0,0 or 0,12), queries
 *   OpenStreetMap Nominatim with locality anchoring and strict cross-city rejection.
 * - Never accepts a cross-city or mismatched institution result (e.g., Hyderabad school
 *   for a Vadlamudi university), never guesses ambiguous matches, and never saves automatically.
 */
export async function resolveRecoveryPointLocation(
  target: RecoveryPointGeocodeTarget,
  signal?: AbortSignal
): Promise<RecoveryPointGeocodeResolution> {
  if (isValidCoordinatePoint(target.latitude, target.longitude)) {
    return {
      status: "saved",
      latitude: target.latitude!,
      longitude: target.longitude!,
    };
  }

  const cleanLoc = cleanRecoveryQueryText(target.location);
  const correctedLoc = expandLocalityTypos(cleanLoc);
  const cleanName = cleanRecoveryQueryText(target.name);
  const cacheKey = `${target.id ?? "x"}|${cleanName}|${cleanLoc}|${
    target.latitude ?? "null"
  }|${target.longitude ?? "null"}`;

  const cached = recoveryPointGeocodeCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  if (cleanLoc.length < 3 && cleanName.length < 3) {
    return {
      status: "not_found",
      latitude: null,
      longitude: null,
      requiresAdminConfirmation: true,
      message:
        "No valid coordinates or searchable address are stored for this recovery point.",
    };
  }

  const localityTerms = extractLocalityTerms(cleanLoc);
  const localityPhrase = extractLocalityQueryPhrase(cleanLoc);

  const nameTokens = Array.from(
    new Set(
      cleanName
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 3)
    )
  );

  let hadNetworkError = false;
  let anchor: LocationSuggestion | null = null;

  // Step 1: Resolve locality anchor first (e.g. "Vadlamudi" -> Chebrolu, Guntur, Andhra Pradesh)
  if (localityPhrase.length >= 3) {
    const locResp = await fetchNominatimSuggestions(localityPhrase, signal);
    if (locResp.networkError) {
      hadNetworkError = true;
    } else if (locResp.suggestions.length > 0) {
      anchor = locResp.suggestions[0];
    }
  }

  // Step 2: Build specific combined queries anchored to city/district/state before bare name
  const queryPlan: Array<{ query: string; boundedAnchor: LocationSuggestion | null }> = [];
  const pushQuery = (q: string, boundedAnchor: LocationSuggestion | null = null) => {
    const trimmed = cleanRecoveryQueryText(q);
    if (
      trimmed.length >= 3 &&
      !queryPlan.some(
        (x) =>
          x.query.toLowerCase() === trimmed.toLowerCase() &&
          Boolean(x.boundedAnchor) === Boolean(boundedAnchor)
      )
    ) {
      queryPlan.push({ query: trimmed, boundedAnchor });
    }
  };

  if (cleanName && correctedLoc && correctedLoc.toLowerCase() !== cleanName.toLowerCase()) {
    pushQuery(`${cleanName}, ${correctedLoc}`, anchor);
    if (cleanLoc !== correctedLoc) {
      pushQuery(`${cleanName}, ${cleanLoc}`, anchor);
    }
  }
  if (cleanName && anchor) {
    const regionParts = [anchor.district || anchor.county, anchor.state]
      .filter(Boolean)
      .join(", ");
    if (regionParts) {
      pushQuery(`${cleanName}, ${regionParts}`, anchor);
    }
    pushQuery(cleanName, anchor);
  }
  if (cleanName) {
    pushQuery(cleanName, null);
  }
  if (correctedLoc && !anchor) {
    pushQuery(correctedLoc, null);
  }

  const verifiedPool: LocationSuggestion[] = [];
  const seenKeys = new Set<string>();
  let rejectedCrossCity = false;

  for (const step of queryPlan) {
    const { suggestions, networkError } = await fetchNominatimSuggestions(
      step.query,
      signal,
      step.boundedAnchor
    );
    if (networkError) {
      hadNetworkError = true;
      continue;
    }
    for (const cand of suggestions) {
      if (!isCandidateLocationConsistent(cand, cleanName, localityTerms, anchor)) {
        rejectedCrossCity = true;
        continue;
      }
      const key = `${cand.latitude.toFixed(4)},${cand.longitude.toFixed(4)}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        verifiedPool.push(cand);
      }
    }
    if (verifiedPool.length > 0 && step.boundedAnchor !== null) {
      break;
    }
  }

  if (verifiedPool.length > 0) {
    const scored = verifiedPool
      .map((cand) => ({
        cand,
        score: scoreCandidateRelevance(cand, nameTokens, localityTerms, anchor),
      }))
      .sort((a, b) => b.score - a.score);

    const best = scored[0];
    const second = scored[1];
    const isAmbiguous = Boolean(
      second &&
        second.score >= best.score - 1 &&
        haversineDistanceKm(
          best.cand.latitude,
          best.cand.longitude,
          second.cand.latitude,
          second.cand.longitude
        ) > 1.5
    );

    if (isAmbiguous) {
      const ambigRes: RecoveryPointGeocodeResolution = {
        status: "ambiguous",
        latitude: null,
        longitude: null,
        candidates: scored.slice(0, 5).map((s) => s.cand),
        requiresAdminConfirmation: true,
        localityLabel:
          anchor?.district || anchor?.city || anchor?.placeName || localityPhrase || undefined,
        message:
          "OpenStreetMap returned multiple distinct candidates in this area. An administrator must review and confirm the exact location on the map before saving.",
      };
      recoveryPointGeocodeCache.set(cacheKey, ambigRes);
      return ambigRes;
    }

    const chosen = best.cand;
    const localityDesc = [chosen.county, chosen.district || chosen.city, chosen.state]
      .filter(Boolean)
      .join(", ");

    const resolved: RecoveryPointGeocodeResolution = {
      status: "geocoded",
      latitude: chosen.latitude,
      longitude: chosen.longitude,
      placeName: chosen.placeName,
      address: chosen.fullLabel,
      osmCategory: chosen.osmCategory,
      osmType: chosen.osmType,
      localityLabel: localityDesc || undefined,
      candidates: scored.slice(0, 5).map((s) => s.cand),
      requiresAdminConfirmation: true,
      message: `Verified candidate '${chosen.placeName}' (${chosen.latitude.toFixed(
        4
      )}, ${chosen.longitude.toFixed(
        4
      )}) via OpenStreetMap (${localityDesc || chosen.fullLabel}). Admin confirmation required before saving.`,
    };
    recoveryPointGeocodeCache.set(cacheKey, resolved);
    return resolved;
  }

  const finalRes: RecoveryPointGeocodeResolution = hadNetworkError
    ? {
        status: "error",
        latitude: null,
        longitude: null,
        requiresAdminConfirmation: true,
        message:
          "Unable to resolve location via OpenStreetMap geocoding right now. An administrator can edit and confirm the coordinates manually on the map.",
      }
    : {
        status: "not_found",
        latitude: null,
        longitude: null,
        requiresAdminConfirmation: true,
        message: rejectedCrossCity
          ? "OpenStreetMap only returned results in a different city or unrelated institution, which were rejected. Use Edit Location to search or place the pin manually on the map."
          : "No matching location was returned by OpenStreetMap geocoding for the saved address/name. An administrator must update and confirm the recovery point location.",
      };
  if (!hadNetworkError) {
    recoveryPointGeocodeCache.set(cacheKey, finalRes);
  }
  return finalRes;
}

export function clearRouteCache(): void {
  routeCache.clear();
  recoveryPointGeocodeCache.clear();
}

function makeRouteCacheKey(from: RouteEndpoint, to: RouteEndpoint): string {
  return `${from.latitude.toFixed(5)},${from.longitude.toFixed(5)}->${to.latitude.toFixed(
    5
  )},${to.longitude.toFixed(5)}`;
}

export function isValidCoordinatePoint(
  lat?: number | null,
  lon?: number | null
): boolean {
  if (lat === null || lat === undefined || lon === null || lon === undefined) {
    return false;
  }
  return validateRecoveryPointCoordinates(String(lat), String(lon)).valid;
}

/**
 * Fetch a real road route from the public OpenStreetMap-based OSRM routing API.
 * Never fabricates straight-line coordinates when routing is unavailable.
 */
export async function fetchRealRoadRoute(
  from: RouteEndpoint,
  to: RouteEndpoint,
  signal?: AbortSignal
): Promise<RoadRouteResult> {
  if (
    !isValidCoordinatePoint(from.latitude, from.longitude) ||
    !isValidCoordinatePoint(to.latitude, to.longitude)
  ) {
    return {
      status: "unavailable",
      coordinates: [],
      distanceKm: null,
      durationMinutes: null,
      message: "Valid non-zero origin and destination coordinates are required for routing.",
    };
  }

  const cacheKey = makeRouteCacheKey(from, to);
  const cached = routeCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const url = `https://router.project-osrm.org/route/v1/driving/${from.longitude},${from.latitude};${to.longitude},${to.latitude}?overview=full&geometries=geojson`;

  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal,
    });
    if (!res.ok) {
      return {
        status: "unavailable",
        coordinates: [],
        distanceKm: null,
        durationMinutes: null,
        message: "Road routing service is currently unavailable.",
      };
    }

    const data = (await res.json()) as OsrmApiResponse;
    const firstRoute = data?.routes?.[0];
    const rawCoords = firstRoute?.geometry?.coordinates;
    if (
      data?.code !== "Ok" ||
      !firstRoute ||
      !Array.isArray(rawCoords) ||
      rawCoords.length < 2
    ) {
      return {
        status: "unavailable",
        coordinates: [],
        distanceKm: null,
        durationMinutes: null,
        message: "No drivable road route was found between these locations.",
      };
    }

    const latLngs: [number, number][] = rawCoords
      .filter(
        (pair) =>
          Array.isArray(pair) &&
          pair.length >= 2 &&
          Number.isFinite(pair[0]) &&
          Number.isFinite(pair[1])
      )
      .map(([lon, lat]) => [lat, lon]);

    if (latLngs.length < 2) {
      return {
        status: "unavailable",
        coordinates: [],
        distanceKm: null,
        durationMinutes: null,
        message: "Road route geometry was incomplete.",
      };
    }

    const distanceKm =
      typeof firstRoute.distance === "number" && Number.isFinite(firstRoute.distance)
        ? Number((firstRoute.distance / 1000).toFixed(2))
        : null;
    const durationMinutes =
      typeof firstRoute.duration === "number" && Number.isFinite(firstRoute.duration)
        ? Math.max(1, Math.round(firstRoute.duration / 60))
        : null;

    const result: RoadRouteResult = {
      status: "ok",
      coordinates: latLngs,
      distanceKm,
      durationMinutes,
    };
    routeCache.set(cacheKey, result);
    return result;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    return {
      status: "unavailable",
      coordinates: [],
      distanceKm: null,
      durationMinutes: null,
      message: "Unable to reach OpenStreetMap road routing right now.",
    };
  }
}
