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

export function clearRouteCache(): void {
  routeCache.clear();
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
