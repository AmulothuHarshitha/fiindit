import React, { useEffect, useRef } from "react";
import L from "leaflet";
import { MapPin } from "lucide-react";

export interface MapMarkerPoint {
  label: string;
  locationName?: string | null;
  latitude: number;
  longitude: number;
  role: "lost" | "found" | "recovery";
  isApproximate?: boolean;
}

interface LocationMapProps {
  points: MapMarkerPoint[];
  distanceKm?: number | null;
  heightClass?: string;
}

export const LocationMap: React.FC<LocationMapProps> = ({
  points,
  distanceKm,
  heightClass = "h-64 sm:h-72",
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);

  const validPoints = points.filter(
    (p) =>
      typeof p.latitude === "number" &&
      typeof p.longitude === "number" &&
      Number.isFinite(p.latitude) &&
      Number.isFinite(p.longitude)
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el || validPoints.length === 0) return;

    try {
      const map = L.map(el, {
        center: [validPoints[0].latitude, validPoints[0].longitude],
        zoom: 14,
        scrollWheelZoom: false,
      });
      mapRef.current = map;

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
      }).addTo(map);

      const allCoords: L.LatLngExpression[] = [];
      const itemPairCoords: L.LatLngExpression[] = [];
      validPoints.forEach((pt) => {
        const color =
          pt.role === "lost"
            ? "#6D28D9"
            : pt.role === "found"
            ? "#10B981"
            : "#F59E0B";
        const coord: L.LatLngExpression = [pt.latitude, pt.longitude];
        allCoords.push(coord);
        if (pt.role === "lost" || pt.role === "found") {
          itemPairCoords.push(coord);
        }

        const marker = L.circleMarker(coord, {
          radius: 9,
          color: "#141236",
          weight: 2,
          fillColor: color,
          fillOpacity: 0.9,
        }).addTo(map);

        const approxTag = pt.isApproximate ? " (Approximate area)" : "";
        marker.bindPopup(
          `<strong>${pt.label}${approxTag}</strong><br/>${pt.locationName || "Unnamed location"}<br/><small>${pt.latitude.toFixed(4)}, ${pt.longitude.toFixed(4)}</small>`
        );
      });

      if (itemPairCoords.length >= 2) {
        L.polyline(itemPairCoords, {
          color: "#141236",
          weight: 2,
          dashArray: "6 6",
        }).addTo(map);
      }

      if (allCoords.length >= 2) {
        map.fitBounds(L.latLngBounds(allCoords), { padding: [36, 36], maxZoom: 15 });
      }
    } catch {
      // Safe guard if rendered in headless DOM without canvas/SVG layout
    }

    return () => {
      if (mapRef.current) {
        try {
          mapRef.current.remove();
        } catch {
          // Safe cleanup in headless DOM environments (e.g., jsdom)
        }
        mapRef.current = null;
      }
    };
  }, [JSON.stringify(validPoints)]);

  if (validPoints.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-[#FAF9FE] p-6 text-center">
        <MapPin className="h-6 w-6 text-slate-400" />
        <p className="mt-2 text-sm font-semibold text-slate-700">
          Map Coordinates Not Provided
        </p>
        <p className="mt-1 max-w-md text-xs text-slate-500">
          No GPS coordinates were attached to display pins on OpenStreetMap. FindIt AI never
          fabricates coordinates; named locations are still used for matching.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-4">
          {validPoints.map((pt, idx) => (
            <span key={`${pt.role}-${pt.label}-${idx}`} className="inline-flex items-center gap-1.5">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  pt.role === "lost"
                    ? "bg-[#6D28D9]"
                    : pt.role === "found"
                    ? "bg-[#10B981]"
                    : "bg-[#F59E0B]"
                }`}
              />
              <span className="font-medium text-[#141236]">{pt.label}</span>
              {pt.locationName && <span className="text-slate-500">({pt.locationName})</span>}
            </span>
          ))}
        </div>
        {distanceKm !== null && distanceKm !== undefined && (
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-[#141236]">
            Approx. {distanceKm} km apart
          </span>
        )}
      </div>

      <div
        ref={containerRef}
        data-testid="location-map-container"
        className={`w-full overflow-hidden rounded-xl border border-slate-200 ${heightClass}`}
      />
      <p className="text-[11px] text-slate-500">
        Map data &copy; OpenStreetMap contributors. Approximate public locations only — never
        live personal tracking or private home addresses.
      </p>
    </div>
  );
};
