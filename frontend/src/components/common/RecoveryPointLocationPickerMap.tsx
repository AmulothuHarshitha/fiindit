import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { CheckCircle2, LocateFixed, MapPin, AlertCircle } from "lucide-react";

export interface CoordinateValidationResult {
  valid: boolean;
  error: string | null;
  latitude?: number;
  longitude?: number;
}

/**
 * Validate recovery point latitude/longitude inputs.
 * Rejects empty, non-numeric, out-of-range, (0, 0), and accidental zero defaults such as (0, 12).
 */
export function validateRecoveryPointCoordinates(
  latRaw: string,
  lonRaw: string
): CoordinateValidationResult {
  if (!latRaw.trim() || !lonRaw.trim()) {
    return { valid: false, error: "Both latitude and longitude are required." };
  }
  const lat = Number(latRaw);
  const lon = Number(lonRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { valid: false, error: "Latitude and longitude must be valid numbers." };
  }
  if (lat < -90 || lat > 90) {
    return { valid: false, error: "Latitude must be between -90 and 90." };
  }
  if (lon < -180 || lon > 180) {
    return { valid: false, error: "Longitude must be between -180 and 180." };
  }
  if (lat === 0 && lon === 0) {
    return {
      valid: false,
      error:
        "Coordinates (0, 0) are not a valid recovery location. Select a point on the map or use your current location.",
    };
  }
  if (lat === 0 || lon === 0) {
    return {
      valid: false,
      error: `Coordinates (${lat}, ${lon}) appear to be an accidental default coordinate. Select a location on the map or enter accurate non-zero coordinates.`,
    };
  }
  return { valid: true, error: null, latitude: lat, longitude: lon };
}

interface RecoveryPointLocationPickerMapProps {
  latitude: string;
  longitude: string;
  onCoordinatesChange: (lat: string, lon: string) => void;
  externalSelectionNotice?: { text: string; key: number } | null;
}

export const RecoveryPointLocationPickerMap: React.FC<
  RecoveryPointLocationPickerMapProps
> = ({ latitude, longitude, onCoordinatesChange, externalSelectionNotice }) => {
  const [mapSelectionActive, setMapSelectionActive] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusVariant, setStatusVariant] = useState<"success" | "error" | "info">(
    "info"
  );

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onCoordinatesChangeRef = useRef(onCoordinatesChange);
  onCoordinatesChangeRef.current = onCoordinatesChange;

  const buildPinIcon = () =>
    L.divIcon({
      className: "findit-admin-rp-pin",
      html: `<div style="width:30px;height:30px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 2px 5px rgba(20,18,54,0.45));"><svg width="28" height="28" viewBox="0 0 24 24" fill="#F59E0B" stroke="#141236" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3" fill="#ffffff"/></svg></div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 29],
    });

  const syncMarkerOnMap = (lat: number, lon: number, zoomLevel?: number) => {
    const map = mapInstanceRef.current;
    const container = mapContainerRef.current;
    if (container) {
      container.setAttribute("data-marker-lat", lat.toFixed(6));
      container.setAttribute("data-marker-lon", lon.toFixed(6));
    }
    if (!map) return;

    try {
      const target: L.LatLngExpression = [lat, lon];
      if (markerRef.current) {
        markerRef.current.setLatLng(target);
      } else {
        const marker = L.marker(target, {
          draggable: true,
          icon: buildPinIcon(),
        }).addTo(map);
        marker.on("dragend", () => {
          const pos = marker.getLatLng();
          const latStr = pos.lat.toFixed(6);
          const lonStr = pos.lng.toFixed(6);
          const checked = validateRecoveryPointCoordinates(latStr, lonStr);
          if (!checked.valid) {
            setStatusVariant("error");
            setStatusMessage(checked.error || "Invalid coordinates selected.");
            return;
          }
          onCoordinatesChangeRef.current(latStr, lonStr);
          setStatusVariant("success");
          setStatusMessage(
            `Marker dragged to (${latStr}, ${lonStr}). Coordinates updated.`
          );
        });
        markerRef.current = marker;
      }

      if (zoomLevel !== undefined) {
        map.setView(target, zoomLevel);
      } else {
        const currentZoom = typeof map.getZoom === "function" ? map.getZoom() : 4;
        map.setView(target, Math.max(currentZoom, 15));
      }
    } catch {
      // Safe guard for headless test DOM without layout
    }
  };

  const clearMarkerFromMap = () => {
    const container = mapContainerRef.current;
    if (container) {
      container.removeAttribute("data-marker-lat");
      container.removeAttribute("data-marker-lon");
    }
    if (markerRef.current) {
      try {
        markerRef.current.remove();
      } catch {
        // Safe cleanup in headless test DOM
      }
      markerRef.current = null;
    }
  };

  // Initialize Leaflet/OpenStreetMap once with neutral overview and NO automatic geolocation call
  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el) return;

    const initialCheck = validateRecoveryPointCoordinates(latitude, longitude);
    const hasInitial =
      initialCheck.valid &&
      initialCheck.latitude !== undefined &&
      initialCheck.longitude !== undefined;

    try {
      const map = L.map(el, {
        center: hasInitial
          ? [initialCheck.latitude!, initialCheck.longitude!]
          : [20.5937, 78.9629],
        zoom: hasInitial ? 15 : 4,
        scrollWheelZoom: false,
      });
      mapInstanceRef.current = map;

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
      }).addTo(map);

      if (hasInitial) {
        syncMarkerOnMap(initialCheck.latitude!, initialCheck.longitude!, 15);
      }

      map.on("click", (evt: L.LeafletMouseEvent) => {
        const latStr = evt.latlng.lat.toFixed(6);
        const lonStr = evt.latlng.lng.toFixed(6);
        const checked = validateRecoveryPointCoordinates(latStr, lonStr);
        if (!checked.valid) {
          setStatusVariant("error");
          setStatusMessage(
            checked.error || "Selected map location has invalid coordinates."
          );
          return;
        }
        onCoordinatesChangeRef.current(latStr, lonStr);
        const zoom =
          typeof map.getZoom === "function" ? Math.max(map.getZoom(), 14) : 14;
        syncMarkerOnMap(checked.latitude!, checked.longitude!, zoom);
        setMapSelectionActive(true);
        setStatusVariant("success");
        setStatusMessage(
          `Map location selected (${latStr}, ${lonStr}). Coordinates and marker updated.`
        );
      });
    } catch {
      // Safe guard for jsdom without canvas layout
    }

    return () => {
      clearMarkerFromMap();
      if (mapInstanceRef.current) {
        try {
          mapInstanceRef.current.remove();
        } catch {
          // Safe cleanup in jsdom
        }
        mapInstanceRef.current = null;
      }
    };
  }, []);

  // Immediately update the map marker whenever latitude/longitude inputs change
  useEffect(() => {
    const checked = validateRecoveryPointCoordinates(latitude, longitude);
    if (
      checked.valid &&
      checked.latitude !== undefined &&
      checked.longitude !== undefined
    ) {
      syncMarkerOnMap(checked.latitude, checked.longitude);
    } else {
      clearMarkerFromMap();
      if (!latitude.trim() && !longitude.trim() && statusVariant === "success") {
        setStatusMessage(null);
      }
    }
  }, [latitude, longitude]);

  useEffect(() => {
    if (externalSelectionNotice?.text) {
      setMapSelectionActive(true);
      setStatusVariant("success");
      setStatusMessage(externalSelectionNotice.text);
    }
  }, [externalSelectionNotice?.key]);

  const handleUseCurrentLocation = () => {
    if (gpsLoading) return;

    if (typeof window !== "undefined" && window.isSecureContext === false) {
      setStatusVariant("error");
      setStatusMessage(
        "Geolocation requires a secure HTTPS connection (or localhost). Select a location on the map or enter coordinates manually."
      );
      return;
    }

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setStatusVariant("error");
      setStatusMessage(
        "Browser geolocation is unavailable on this device. Use 'Select Location on Map' or enter coordinates manually."
      );
      return;
    }

    setGpsLoading(true);
    setStatusVariant("info");
    setStatusMessage("Requesting browser location permission...");

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLoading(false);
        const latStr = pos.coords.latitude.toFixed(6);
        const lonStr = pos.coords.longitude.toFixed(6);
        const checked = validateRecoveryPointCoordinates(latStr, lonStr);
        if (!checked.valid) {
          setStatusVariant("error");
          setStatusMessage(
            checked.error || "Detected coordinates were invalid and not applied."
          );
          return;
        }

        onCoordinatesChange(latStr, lonStr);
        syncMarkerOnMap(checked.latitude!, checked.longitude!, 16);

        const acc =
          typeof pos.coords.accuracy === "number" &&
          Number.isFinite(pos.coords.accuracy)
            ? Math.round(pos.coords.accuracy)
            : null;
        const accSuffix =
          acc !== null
            ? acc > 1000
              ? ` (approx. ±${(acc / 1000).toFixed(1)} km — click the map or drag the pin to refine)`
              : ` (±${acc} m accuracy)`
            : "";

        setStatusVariant("success");
        setStatusMessage(
          `Current location captured (${latStr}, ${lonStr})${accSuffix}. Latitude, longitude, and map marker updated.`
        );
      },
      (err) => {
        setGpsLoading(false);
        setStatusVariant("error");
        if (err?.code === 1) {
          setStatusMessage(
            "Location permission denied. Allow location access in your browser settings, click the map, or enter coordinates manually."
          );
        } else if (err?.code === 2) {
          setStatusMessage(
            "Current position is unavailable right now. Click the map to select a location or enter coordinates manually."
          );
        } else if (err?.code === 3) {
          setStatusMessage(
            "Location request timed out. Please try again, click the map, or enter coordinates manually."
          );
        } else {
          setStatusMessage(
            "Unable to obtain current location. Click the map to select a location or enter coordinates manually."
          );
        }
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleActivateMapSelection = () => {
    setMapSelectionActive(true);
    setStatusVariant("info");
    setStatusMessage(
      "Click anywhere on the OpenStreetMap map below to populate latitude and longitude and place the marker."
    );
    if (
      mapContainerRef.current &&
      typeof mapContainerRef.current.scrollIntoView === "function"
    ) {
      mapContainerRef.current.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  };

  const hasTypedPair = latitude.trim() !== "" && longitude.trim() !== "";
  const liveValidation = hasTypedPair
    ? validateRecoveryPointCoordinates(latitude, longitude)
    : null;

  return (
    <div className="rounded-xl border border-slate-200 bg-[#FAF9FE] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-[#141236]">
            Recovery Point Coordinates Picker (OpenStreetMap)
          </p>
          <p className="text-[11px] text-slate-600">
            Use GPS only when permitted, click on the map, or enter accurate coordinates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleUseCurrentLocation}
            disabled={gpsLoading}
            className="btn-secondary px-3 py-1.5 text-xs"
          >
            <LocateFixed className="h-3.5 w-3.5 text-[#6D28D9]" />
            {gpsLoading ? "Locating..." : "Use My Current Location"}
          </button>
          <button
            type="button"
            onClick={handleActivateMapSelection}
            className={`px-3 py-1.5 text-xs ${
              mapSelectionActive ? "btn-primary" : "btn-secondary"
            }`}
          >
            <MapPin className="h-3.5 w-3.5" />
            Select Location on Map
          </button>
        </div>
      </div>

      <div
        ref={mapContainerRef}
        data-testid="admin-recovery-point-map"
        className={`h-60 w-full overflow-hidden rounded-xl border bg-slate-100 transition ${
          mapSelectionActive
            ? "border-[#6D28D9] ring-2 ring-[#6D28D9]/25"
            : "border-slate-200"
        }`}
      />

      <p className="text-[11px] text-slate-500">
        Map data &copy; OpenStreetMap contributors. Click on the map to set coordinates or
        drag the marker to adjust. Changing Latitude or Longitude above moves the marker
        immediately.
      </p>

      {liveValidation && !liveValidation.valid && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{liveValidation.error}</span>
        </div>
      )}

      {statusMessage && (
        <div
          role={statusVariant === "error" ? "alert" : "status"}
          className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
            statusVariant === "error"
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : statusVariant === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-violet-200 bg-violet-50 text-[#141236]"
          }`}
        >
          {statusVariant === "error" ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#6D28D9]" />
          )}
          <span>{statusMessage}</span>
        </div>
      )}
    </div>
  );
};
