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
  status: "saved" | "geocoded" | "not_found" | "error";
  latitude: number | null;
  longitude: number | null;
  placeName?: string;
  address?: string;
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

function scoreCandidateRelevance(
  cand: LocationSuggestion,
  tokens: string[]
): number {
  const hay = `${cand.placeName} ${cand.address} ${cand.fullLabel}`.toLowerCase();
  let score = 0;
  for (const tok of tokens) {
    if (hay.includes(tok)) {
      score += 2;
    } else if (tok.length >= 5 && hay.includes(tok.slice(0, 4))) {
      // Partial stem match for minor spelling typos (e.g., vadlmudi -> vadlamudi)
      score += 1;
    }
  }
  return score;
}

/**
 * Resolve usable coordinates for a Recovery Point:
 * - Uses saved database coordinates immediately when valid.
 * - Only if saved coordinates are missing or invalid (e.g., 0,0 or 0,12), attempts
 *   OpenStreetMap Nominatim geocoding using the saved address and name.
 * - Never fabricates, hardcodes, or guesses fallback coordinates.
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
  const cleanName = cleanRecoveryQueryText(target.name);
  const cacheKey = `${target.id ?? "x"}|${cleanName}|${cleanLoc}|${
    target.latitude ?? "null"
  }|${target.longitude ?? "null"}`;

  const cached = recoveryPointGeocodeCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const candidates: string[] = [];
  if (cleanLoc.length >= 3 && cleanName.length >= 3 && cleanLoc.toLowerCase() !== cleanName.toLowerCase()) {
    candidates.push(`${cleanName}, ${cleanLoc}`);
  }
  if (cleanLoc.length >= 3) {
    candidates.push(cleanLoc);
  }
  if (cleanName.length >= 3 && !candidates.includes(cleanName)) {
    candidates.push(cleanName);
  }

  if (candidates.length === 0) {
    const emptyRes: RecoveryPointGeocodeResolution = {
      status: "not_found",
      latitude: null,
      longitude: null,
      message:
        "No valid coordinates or searchable address are stored for this recovery point.",
    };
    return emptyRes;
  }

  const relevanceTokens = Array.from(
    new Set(
      `${cleanName} ${cleanLoc}`
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 3)
    )
  );

  let hadNetworkError = false;

  for (const query of candidates) {
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&q=${encodeURIComponent(
        query
      )}`;
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal,
      });
      if (!res.ok) {
        hadNetworkError = true;
        continue;
      }
      const rawList = (await res.json()) as NominatimRawResult[];
      if (!Array.isArray(rawList) || rawList.length === 0) {
        continue;
      }
      const validSuggestions = rawList
        .map(formatNominatimSuggestion)
        .filter((item): item is LocationSuggestion => item !== null);
      if (validSuggestions.length === 0) {
        continue;
      }

      let best = validSuggestions[0];
      let bestScore = scoreCandidateRelevance(best, relevanceTokens);
      for (let i = 1; i < validSuggestions.length; i += 1) {
        const sc = scoreCandidateRelevance(validSuggestions[i], relevanceTokens);
        if (sc > bestScore) {
          best = validSuggestions[i];
          bestScore = sc;
        }
      }

      const resolved: RecoveryPointGeocodeResolution = {
        status: "geocoded",
        latitude: best.latitude,
        longitude: best.longitude,
        placeName: best.placeName,
        address: best.fullLabel,
        message: `Geocoded '${best.placeName}' (${best.latitude.toFixed(
          4
        )}, ${best.longitude.toFixed(
          4
        )}) via OpenStreetMap from saved recovery desk details.`,
      };
      recoveryPointGeocodeCache.set(cacheKey, resolved);
      return resolved;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw err;
      }
      hadNetworkError = true;
    }
  }

  const finalRes: RecoveryPointGeocodeResolution = hadNetworkError
    ? {
        status: "error",
        latitude: null,
        longitude: null,
        message:
          "Unable to resolve location via OpenStreetMap geocoding right now. An administrator can edit and save the coordinates directly.",
      }
    : {
        status: "not_found",
        latitude: null,
        longitude: null,
        message:
          "No matching location was returned by OpenStreetMap geocoding for the saved address/name. An administrator should update the recovery point location.",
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
