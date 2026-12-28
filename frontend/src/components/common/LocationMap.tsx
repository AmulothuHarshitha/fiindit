import React, { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { MapPin, Navigation, Route } from "lucide-react";
import {
  fetchRealRoadRoute,
  isValidCoordinatePoint,
  type RoadRouteResult,
} from "../../utils/routing";

export interface MapMarkerPoint {
  label: string;
  locationName?: string | null;
  latitude: number;
  longitude: number;
  role: "lost" | "found" | "recovery";
  isApproximate?: boolean;
}

export interface MapRouteRequest {
  id: string;
  label: string;
  from: MapMarkerPoint;
  to: MapMarkerPoint;
  color: string;
}

interface RouteSummaryState {
  id: string;
  label: string;
  color: string;
  loading: boolean;
  result?: RoadRouteResult;
}

interface LocationMapProps {
  points: MapMarkerPoint[];
  distanceKm?: number | null;
  heightClass?: string;
  routes?: MapRouteRequest[];
  enableLostToFoundRoute?: boolean;
  mapTestId?: string;
}

function buildMarkerIcon(role: "lost" | "found" | "recovery"): L.DivIcon {
  const bg =
    role === "lost" ? "#6D28D9" : role === "found" ? "#10B981" : "#F59E0B";
  const badge = role === "lost" ? "L" : role === "found" ? "F" : "R";
  return L.divIcon({
    className: `findit-map-pin findit-map-pin-${role}`,
    html: `<div style="position:relative;width:30px;height:36px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 2px 5px rgba(15,23,42,0.45));"><svg width="30" height="36" viewBox="0 0 24 28" fill="${bg}" stroke="#141236" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11c0 5.5-5.5 11.2-7.4 13a1 1 0 0 1-1.2 0C9.5 22.2 4 16.5 4 11a8 8 0 0 1 16 0Z"/></svg><span style="position:absolute;top:6px;font-size:10px;font-weight:800;color:#ffffff;font-family:system-ui,sans-serif;">${badge}</span></div>`,
    iconSize: [30, 36],
    iconAnchor: [15, 34],
    popupAnchor: [0, -30],
  });
}

export const LocationMap: React.FC<LocationMapProps> = ({
  points,
  distanceKm,
  heightClass = "h-64 sm:h-80",
  routes = [],
  enableLostToFoundRoute = true,
  mapTestId = "location-map-container",
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const routeLayersRef = useRef<L.Polyline[]>([]);
  const [routeSummaries, setRouteSummaries] = useState<RouteSummaryState[]>([]);

  const validPoints = useMemo(
    () =>
      points.filter((p) => isValidCoordinatePoint(p.latitude, p.longitude)),
    [JSON.stringify(points)]
  );

  const effectiveRoutes = useMemo(() => {
    const list: MapRouteRequest[] = [];
    const lostPt = validPoints.find((p) => p.role === "lost");
    const foundPt = validPoints.find((p) => p.role === "found");
    const hasExplicitLostToFound = routes.some((r) => r.id === "lost_to_found");

    if (enableLostToFoundRoute && lostPt && foundPt && !hasExplicitLostToFound) {
      list.push({
        id: "lost_to_found",
        label: "Lost → Found Road Route",
        from: lostPt,
        to: foundPt,
        color: "#6D28D9",
      });
    }

    routes.forEach((r) => {
      if (
        isValidCoordinatePoint(r.from.latitude, r.from.longitude) &&
        isValidCoordinatePoint(r.to.latitude, r.to.longitude)
      ) {
        list.push(r);
      }
    });

    return list;
  }, [validPoints, JSON.stringify(routes), enableLostToFoundRoute]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || validPoints.length === 0) {
      setRouteSummaries([]);
      return;
    }

    const abortController = new AbortController();
    routeLayersRef.current = [];
    let map: L.Map | null = null;
    const allBoundsCoords: L.LatLngExpression[] = [];

    try {
      map = L.map(el, {
        center: [validPoints[0].latitude, validPoints[0].longitude],
        zoom: 14,
        scrollWheelZoom: false,
      });
      mapRef.current = map;

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
      }).addTo(map);

      validPoints.forEach((pt) => {
        const coord: L.LatLngExpression = [pt.latitude, pt.longitude];
        allBoundsCoords.push(coord);

        const marker = L.marker(coord, {
          icon: buildMarkerIcon(pt.role),
        }).addTo(map!);

        const approxTag = pt.isApproximate ? " (Approximate area)" : "";
        marker.bindPopup(
          `<strong>${pt.label}${approxTag}</strong><br/>${
            pt.locationName || "Reported location"
          }<br/><small>${pt.latitude.toFixed(4)}, ${pt.longitude.toFixed(4)}</small>`
        );
      });

      if (allBoundsCoords.length >= 2) {
        map.fitBounds(L.latLngBounds(allBoundsCoords), {
          padding: [40, 40],
          maxZoom: 15,
        });
      }
    } catch {
      // Safe guard if rendered in headless DOM without canvas/SVG layout
    }

    if (effectiveRoutes.length === 0) {
      setRouteSummaries([]);
    } else {
      setRouteSummaries(
        effectiveRoutes.map((r) => ({
          id: r.id,
          label: r.label,
          color: r.color,
          loading: true,
        }))
      );

      void (async () => {
        const computed: RouteSummaryState[] = await Promise.all<RouteSummaryState>(
          effectiveRoutes.map(async (req): Promise<RouteSummaryState> => {
            try {
              const result = await fetchRealRoadRoute(
                req.from,
                req.to,
                abortController.signal
              );
              return {
                id: req.id,
                label: req.label,
                color: req.color,
                loading: false,
                result,
              };
            } catch (err) {
              if (err instanceof DOMException && err.name === "AbortError") {
                throw err;
              }
              return {
                id: req.id,
                label: req.label,
                color: req.color,
                loading: false,
                result: {
                  status: "unavailable" as const,
                  coordinates: [],
                  distanceKm: null,
                  durationMinutes: null,
                  message: "Road route unavailable.",
                },
              };
            }
          })
        ).catch(() => [] as RouteSummaryState[]);

        if (abortController.signal.aborted || computed.length === 0) {
          return;
        }

        setRouteSummaries(computed);

        if (map) {
          const combinedCoords: L.LatLngExpression[] = [...allBoundsCoords];
          computed.forEach((item) => {
            if (
              item.result?.status === "ok" &&
              item.result.coordinates.length >= 2
            ) {
              try {
                const poly = L.polyline(item.result.coordinates, {
                  color: item.color,
                  weight: 4,
                  opacity: 0.88,
                }).addTo(map!);
                routeLayersRef.current.push(poly);
                item.result.coordinates.forEach((c) => combinedCoords.push(c));
              } catch {
                // Safe guard for headless DOM
              }
            }
          });

          if (combinedCoords.length >= 2) {
            try {
              map.fitBounds(L.latLngBounds(combinedCoords), {
                padding: [40, 40],
                maxZoom: 15,
              });
            } catch {
              // ignore headless DOM fitBounds error
            }
          }
        }
      })();
    }

    return () => {
      abortController.abort();
      routeLayersRef.current = [];
      if (mapRef.current) {
        try {
          mapRef.current.remove();
        } catch {
          // Safe cleanup in headless DOM environments (e.g., jsdom)
        }
        mapRef.current = null;
      }
    };
  }, [JSON.stringify(validPoints), JSON.stringify(effectiveRoutes)]);

  if (validPoints.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-[#FAF9FE] p-6 text-center">
        <MapPin className="h-6 w-6 text-slate-400" />
        <p className="mt-2 text-sm font-semibold text-slate-700">
          Map Coordinates Not Provided
        </p>
        <p className="mt-1 max-w-md text-xs text-slate-500">
          No GPS or map coordinates were attached to display pins or routes on
          OpenStreetMap. FindIt AI never fabricates coordinates or routes; named
          locations are still used for matching.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Marker Legend & Straight-Line Reference */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div
          aria-label="Map marker legend"
          className="flex flex-wrap items-center gap-x-4 gap-y-1.5"
        >
          {validPoints.map((pt, idx) => (
            <span
              key={`${pt.role}-${pt.label}-${idx}`}
              className="inline-flex items-center gap-1.5"
            >
              <span
                className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold text-white ${
                  pt.role === "lost"
                    ? "bg-[#6D28D9]"
                    : pt.role === "found"
                    ? "bg-[#10B981]"
                    : "bg-[#F59E0B]"
                }`}
              >
                {pt.role === "lost" ? "L" : pt.role === "found" ? "F" : "R"}
              </span>
              <span className="font-semibold text-[#141236]">{pt.label}</span>
              {pt.locationName && (
                <span className="text-slate-500">({pt.locationName})</span>
              )}
            </span>
          ))}
        </div>
        {distanceKm !== null && distanceKm !== undefined && (
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-[#141236]">
            Approx. {distanceKm} km apart
          </span>
        )}
      </div>

      {/* Interactive Responsive Map Container */}
      <div
        ref={containerRef}
        data-testid={mapTestId}
        className={`w-full overflow-hidden rounded-xl border border-slate-200 ${heightClass}`}
      />

      {/* Real OSRM Road Route Legend & Distances */}
      {routeSummaries.length > 0 && (
        <div
          aria-label="Map route legend"
          className="grid gap-2 sm:grid-cols-2"
        >
          {routeSummaries.map((rt) => (
            <div
              key={rt.id}
              data-testid={`route-summary-${rt.id}`}
              className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-[#FAF9FE] px-3 py-2 text-xs"
            >
              <span
                className="mt-1.5 h-1.5 w-5 shrink-0 rounded-full"
                style={{ backgroundColor: rt.color }}
              />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 font-semibold text-[#141236]">
                  {rt.id === "handover_route" ? (
                    <Navigation className="h-3.5 w-3.5 text-[#D97706]" />
                  ) : (
                    <Route className="h-3.5 w-3.5 text-[#6D28D9]" />
                  )}
                  <span>{rt.label}</span>
                </p>
                {rt.loading ? (
                  <p className="text-[11px] text-slate-500">
                    Calculating road route via OpenStreetMap...
                  </p>
                ) : rt.result?.status === "ok" ? (
                  <p className="text-[11px] text-slate-700">
                    <strong>{rt.result.distanceKm} km</strong> road distance
                    {rt.result.durationMinutes
                      ? ` (~${rt.result.durationMinutes} min via OSRM)`
                      : " via OSRM"}
                  </p>
                ) : (
                  <p className="text-[11px] text-slate-500">
                    {rt.result?.message || "Road route unavailable."}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="text-[11px] text-slate-500">
        Map &amp; road routing data &copy; OpenStreetMap contributors (OSRM).
        Approximate public areas only — never live personal tracking or private
        home addresses.
      </p>
    </div>
  );
};
