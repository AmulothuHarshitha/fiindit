import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { CheckCircle2, LocateFixed, MapPin, Search, X } from "lucide-react";
import type { LocationCategory } from "../../types";
import {
  LocationAutocompleteInput,
  type LocationSuggestion,
} from "./LocationAutocompleteInput";
import { validateRecoveryPointCoordinates } from "./RecoveryPointLocationPickerMap";

export const LOCATION_CATEGORIES: LocationCategory[] = [
  "College",
  "Bus",
  "Railway Station",
  "Public Place",
  "Other",
];

interface NominatimCandidate {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
}

interface LocationPickerSectionProps {
  mode: "lost" | "found";
  locationName: string;
  onLocationNameChange: (val: string) => void;
  locationCategory: LocationCategory | "";
  onLocationCategoryChange: (val: LocationCategory | "") => void;
  locationDescription: string;
  onLocationDescriptionChange: (val: string) => void;
  eventDate: string;
  onEventDateChange: (val: string) => void;
  eventTime: string;
  onEventTimeChange: (val: string) => void;
  latitude: string;
  onLatitudeChange: (val: string) => void;
  longitude: string;
  onLongitudeChange: (val: string) => void;
}

export const LocationPickerSection: React.FC<LocationPickerSectionProps> = ({
  mode,
  locationName,
  onLocationNameChange,
  locationCategory,
  onLocationCategoryChange,
  locationDescription,
  onLocationDescriptionChange,
  eventDate,
  onEventDateChange,
  eventTime,
  onEventTimeChange,
  latitude,
  onLatitudeChange,
  longitude,
  onLongitudeChange,
}) => {
  const isLost = mode === "lost";
  const prefix = isLost ? "lost" : "found";

  // Interactive draft state: GPS, search, and map pins NEVER overwrite saved coordinates until confirmed.
  const [searchQuery, setSearchQuery] = useState("");
  const [searchingAddress, setSearchingAddress] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<NominatimCandidate[]>([]);

  const [draftLat, setDraftLat] = useState<string>(latitude);
  const [draftLon, setDraftLon] = useState<string>(longitude);
  const [draftAddress, setDraftAddress] = useState<string>("");
  const [hasUnconfirmedDraft, setHasUnconfirmedDraft] = useState(false);
  const [isConfirmed, setIsConfirmed] = useState(Boolean(latitude && longitude));

  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);
  const [useApproximateCoords, setUseApproximateCoords] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const useApproxRef = useRef(useApproximateCoords);
  useApproxRef.current = useApproximateCoords;

  const formatCoord = (val: number, approximate: boolean) =>
    approximate ? val.toFixed(2) : val.toFixed(5);

  const buildPinIcon = () =>
    L.divIcon({
      className: "findit-picker-pin",
      html: `<div style="width:28px;height:28px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 2px 4px rgba(15,23,42,0.45));"><svg width="26" height="26" viewBox="0 0 24 24" fill="${
        isLost ? "#6D28D9" : "#10B981"
      }" stroke="#141236" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3" fill="#ffffff"/></svg></div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 27],
    });

  // Place or move draggable Leaflet marker whenever draft coordinates change
  const placeDraftMarker = (lat: number, lon: number, panZoom?: number) => {
    const map = mapInstanceRef.current;
    const container = mapContainerRef.current;
    if (container) {
      container.setAttribute("data-marker-lat", lat.toFixed(6));
      container.setAttribute("data-marker-lon", lon.toFixed(6));
    }
    if (!map) return;
    try {
      const latLng: L.LatLngExpression = [lat, lon];
      if (markerRef.current) {
        markerRef.current.setLatLng(latLng);
      } else {
        const marker = L.marker(latLng, {
          draggable: true,
          icon: buildPinIcon(),
        }).addTo(map);
        marker.on("dragend", () => {
          const pos = marker.getLatLng();
          const finalLat = formatCoord(pos.lat, useApproxRef.current);
          const finalLon = formatCoord(pos.lng, useApproxRef.current);
          const checked = validateRecoveryPointCoordinates(finalLat, finalLon);
          if (!checked.valid) {
            setGpsNotice(checked.error || "Invalid coordinates selected.");
            return;
          }
          setDraftLat(finalLat);
          setDraftLon(finalLon);
          onLatitudeChange(finalLat);
          onLongitudeChange(finalLon);
          setHasUnconfirmedDraft(false);
          setIsConfirmed(true);
          if (mapContainerRef.current) {
            mapContainerRef.current.setAttribute(
              "data-marker-lat",
              Number(finalLat).toFixed(6)
            );
            mapContainerRef.current.setAttribute(
              "data-marker-lon",
              Number(finalLon).toFixed(6)
            );
          }
          setGpsNotice(
            "Marker adjusted on map and coordinates synchronized with your report."
          );
        });
        markerRef.current = marker;
      }
      if (panZoom) {
        map.setView(latLng, panZoom);
      } else {
        map.panTo(latLng);
      }
    } catch {
      // Safe guard for headless test DOM
    }
  };

  // Initialize Leaflet map with neutral overview and ZERO initial default marker
  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el) return;

    try {
      const map = L.map(el, {
        center: [20.5937, 78.9629],
        zoom: 4,
        scrollWheelZoom: false,
      });
      mapInstanceRef.current = map;

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
      }).addTo(map);

      map.on("click", (evt: L.LeafletMouseEvent) => {
        const clickedLat = evt.latlng.lat;
        const clickedLon = evt.latlng.lng;
        const finalLat = formatCoord(clickedLat, useApproxRef.current);
        const finalLon = formatCoord(clickedLon, useApproxRef.current);
        const checked = validateRecoveryPointCoordinates(finalLat, finalLon);
        if (!checked.valid) {
          setGpsNotice(checked.error || "Selected point has invalid coordinates.");
          return;
        }
        setDraftLat(finalLat);
        setDraftLon(finalLon);
        onLatitudeChange(finalLat);
        onLongitudeChange(finalLon);
        setHasUnconfirmedDraft(false);
        setIsConfirmed(true);
        setGpsNotice(
          "Map point selected and coordinates synchronized. Drag the pin to fine-tune if needed."
        );
        placeDraftMarker(clickedLat, clickedLon, Math.max(map.getZoom(), 14));
      });
    } catch {
      // Safe guard for jsdom / unit test environment without canvas layout
    }

    return () => {
      if (markerRef.current) {
        try {
          markerRef.current.remove();
        } catch {
          // ignore cleanup error
        }
        markerRef.current = null;
      }
      if (mapInstanceRef.current) {
        try {
          mapInstanceRef.current.remove();
        } catch {
          // ignore cleanup error
        }
        mapInstanceRef.current = null;
      }
    };
  }, []);

  const handleToggleApproximate = (checked: boolean) => {
    setUseApproximateCoords(checked);
    if (checked) {
      if (draftLat.trim() !== "" && Number.isFinite(Number(draftLat))) {
        const roundedLat = Number(draftLat).toFixed(2);
        setDraftLat(roundedLat);
        if (isConfirmed && latitude.trim() !== "") {
          onLatitudeChange(roundedLat);
        }
      }
      if (draftLon.trim() !== "" && Number.isFinite(Number(draftLon))) {
        const roundedLon = Number(draftLon).toFixed(2);
        setDraftLon(roundedLon);
        if (isConfirmed && longitude.trim() !== "") {
          onLongitudeChange(roundedLon);
        }
      }
    }
  };

  const handleSearchAddress = async () => {
    const q = searchQuery.trim();
    if (!q || searchingAddress) return;
    setSearchingAddress(true);
    setSearchError(null);
    setSearchResults([]);
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(
        q
      )}`;
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) {
        throw new Error(`Geocoding service responded with status ${res.status}.`);
      }
      const data = (await res.json()) as NominatimCandidate[];
      if (!Array.isArray(data) || data.length === 0) {
        setSearchError(
          "No matching address found on OpenStreetMap. Try a broader place name or click the map directly."
        );
        return;
      }
      setSearchResults(data);
      // Stage top candidate as unconfirmed draft pin so user can verify/drag before confirming
      const top = data[0];
      const latNum = Number(top.lat);
      const lonNum = Number(top.lon);
      if (Number.isFinite(latNum) && Number.isFinite(lonNum)) {
        setDraftLat(formatCoord(latNum, useApproximateCoords));
        setDraftLon(formatCoord(lonNum, useApproximateCoords));
        setDraftAddress(top.display_name);
        setHasUnconfirmedDraft(true);
        setIsConfirmed(false);
        setGpsNotice(
          "Address placed on map. Select another result, drag the pin, or click 'Confirm Location' to save."
        );
        placeDraftMarker(latNum, lonNum, 15);
      }
    } catch {
      setSearchError(
        "Unable to search addresses right now. You can enter a location name manually or click the map directly."
      );
    } finally {
      setSearchingAddress(false);
    }
  };

  const handleSelectSearchCandidate = (cand: NominatimCandidate) => {
    const latNum = Number(cand.lat);
    const lonNum = Number(cand.lon);
    if (!Number.isFinite(latNum) || !Number.isFinite(lonNum)) return;
    setDraftLat(formatCoord(latNum, useApproximateCoords));
    setDraftLon(formatCoord(lonNum, useApproximateCoords));
    setDraftAddress(cand.display_name);
    setHasUnconfirmedDraft(true);
    setIsConfirmed(false);
    setSearchResults([]);
    setGpsNotice(
      "Location staged on map. Drag the marker if needed and click 'Confirm Location' to save."
    );
    placeDraftMarker(latNum, lonNum, 15);
  };

  const handleRequestGps = () => {
    setGpsNotice(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsNotice(
        "Browser GPS is unavailable here. Search an address, click on the map, or enter a location name manually."
      );
      return;
    }

    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const latNum = pos.coords.latitude;
        const lonNum = pos.coords.longitude;
        const formattedLat = formatCoord(latNum, useApproximateCoords);
        const formattedLon = formatCoord(lonNum, useApproximateCoords);
        const accMeters =
          typeof pos.coords.accuracy === "number" && Number.isFinite(pos.coords.accuracy)
            ? Math.round(pos.coords.accuracy)
            : null;

        setDraftLat(formattedLat);
        setDraftLon(formattedLon);
        setHasUnconfirmedDraft(true);
        setIsConfirmed(false);
        placeDraftMarker(latNum, lonNum, 15);

        const accuracyNote =
          accMeters !== null
            ? accMeters > 1000
              ? ` (low browser IP/Wi-Fi accuracy ~${(accMeters / 1000).toFixed(1)} km — please verify or drag the map pin)`
              : ` (±${accMeters} m accuracy)`
            : "";
        setGpsNotice(
          `Detected position on map${accuracyNote}. Review or drag the marker, then click 'Confirm Location' to save.`
        );
        setGpsLoading(false);
      },
      () => {
        // Never fall back to default coordinates when GPS is denied or unavailable
        setGpsNotice(
          "GPS permission was denied or unavailable. No coordinates were set — search an address, click the map, or enter a location name manually."
        );
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleConfirmLocation = () => {
    const cleanLat = draftLat.trim();
    const cleanLon = draftLon.trim();
    if ((cleanLat !== "") !== (cleanLon !== "")) {
      setGpsNotice("Please provide both latitude and longitude, or clear coordinates before confirming.");
      return;
    }

    if (cleanLat !== "" && cleanLon !== "") {
      const checked = validateRecoveryPointCoordinates(cleanLat, cleanLon);
      if (!checked.valid || checked.latitude === undefined || checked.longitude === undefined) {
        setGpsNotice(
          checked.error ||
            "Coordinates must be valid (-90..90 latitude, -180..180 longitude, non-zero)."
        );
        return;
      }
      const finalLat = formatCoord(checked.latitude, useApproximateCoords);
      const finalLon = formatCoord(checked.longitude, useApproximateCoords);
      setDraftLat(finalLat);
      setDraftLon(finalLon);
      onLatitudeChange(finalLat);
      onLongitudeChange(finalLon);
      placeDraftMarker(Number(finalLat), Number(finalLon));
    } else {
      onLatitudeChange("");
      onLongitudeChange("");
    }

    if (!locationName.trim() && draftAddress.trim()) {
      const shortLabel = draftAddress.split(",").slice(0, 2).join(", ").trim();
      onLocationNameChange(shortLabel || draftAddress.trim());
    }

    setHasUnconfirmedDraft(false);
    setIsConfirmed(true);
    setGpsNotice("Location confirmed and ready to save with your report.");
  };

  const handleClearLocation = () => {
    setSearchQuery("");
    setSearchError(null);
    setSearchResults([]);
    setDraftLat("");
    setDraftLon("");
    setDraftAddress("");
    setHasUnconfirmedDraft(false);
    setIsConfirmed(false);
    setGpsNotice("Location cleared. Your report will be saved without location coordinates.");

    onLocationNameChange("");
    onLocationCategoryChange("");
    onLocationDescriptionChange("");
    onLatitudeChange("");
    onLongitudeChange("");

    if (mapContainerRef.current) {
      mapContainerRef.current.removeAttribute("data-marker-lat");
      mapContainerRef.current.removeAttribute("data-marker-lon");
    }
    if (markerRef.current) {
      try {
        markerRef.current.remove();
      } catch {
        // ignore headless cleanup
      }
      markerRef.current = null;
    }
  };

  const handleAutocompleteSelect = (suggestion: LocationSuggestion) => {
    const finalLat = formatCoord(suggestion.latitude, useApproximateCoords);
    const finalLon = formatCoord(suggestion.longitude, useApproximateCoords);
    const checked = validateRecoveryPointCoordinates(finalLat, finalLon);
    if (!checked.valid || checked.latitude === undefined || checked.longitude === undefined) {
      setGpsNotice(checked.error || "Selected suggestion has invalid coordinates.");
      return;
    }
    onLocationNameChange(suggestion.fullLabel);
    setDraftAddress(suggestion.fullLabel);
    setDraftLat(finalLat);
    setDraftLon(finalLon);
    onLatitudeChange(finalLat);
    onLongitudeChange(finalLon);
    setHasUnconfirmedDraft(false);
    setIsConfirmed(true);
    setSearchResults([]);
    setSearchError(null);
    placeDraftMarker(checked.latitude, checked.longitude, 15);
    setGpsNotice(
      `Selected '${suggestion.placeName}' (${finalLat}, ${finalLon}). Address, coordinates, and map marker updated.`
    );
  };

  const handleManualLatChange = (val: string) => {
    setDraftLat(val);
    setHasUnconfirmedDraft(val.trim() !== "" || draftLon.trim() !== "");
    setIsConfirmed(false);
    if (val.trim() === "" && draftLon.trim() === "") {
      onLatitudeChange("");
      onLongitudeChange("");
    }
  };

  const handleManualLonChange = (val: string) => {
    setDraftLon(val);
    setHasUnconfirmedDraft(draftLat.trim() !== "" || val.trim() !== "");
    setIsConfirmed(false);
    if (draftLat.trim() === "" && val.trim() === "") {
      onLatitudeChange("");
      onLongitudeChange("");
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor={`${prefix}-location`}
            className="mb-1 block text-sm font-medium text-slate-700"
          >
            {isLost ? "Lost location name" : "Found location name"}
          </label>
          <LocationAutocompleteInput
            id={`${prefix}-location`}
            ariaLabel={isLost ? "Lost location name" : "Found location name"}
            placeholder={
              isLost
                ? "Search lost place, landmark, bus stop, or city..."
                : "Search found place, landmark, bus stop, or city..."
            }
            value={locationName}
            onChange={onLocationNameChange}
            onSelectSuggestion={handleAutocompleteSelect}
          />
        </div>

        <div>
          <label
            htmlFor={`${prefix}-location-category`}
            className="mb-1 block text-sm font-medium text-slate-700"
          >
            Location category
          </label>
          <select
            id={`${prefix}-location-category`}
            className="input-field"
            value={locationCategory}
            onChange={(e) =>
              onLocationCategoryChange(e.target.value as LocationCategory | "")
            }
          >
            <option value="">Select category (optional)</option>
            {LOCATION_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor={`${prefix}-date`}
            className="mb-1 block text-sm font-medium text-slate-700"
          >
            {isLost ? "Approximate lost date" : "Approximate found date"}
          </label>
          <input
            id={`${prefix}-date`}
            type="date"
            className="input-field"
            value={eventDate}
            onChange={(e) => onEventDateChange(e.target.value)}
          />
        </div>
        <div>
          <label
            htmlFor={`${prefix}-time`}
            className="mb-1 block text-sm font-medium text-slate-700"
          >
            {isLost ? "Approximate lost time" : "Approximate found time"}
          </label>
          <input
            id={`${prefix}-time`}
            type="time"
            className="input-field"
            value={eventTime}
            onChange={(e) => onEventTimeChange(e.target.value)}
          />
        </div>
      </div>

      <div>
        <label
          htmlFor={`${prefix}-location-description`}
          className="mb-1 block text-sm font-medium text-slate-700"
        >
          {isLost
            ? "Last-known location description (optional)"
            : "Additional location description (optional)"}
        </label>
        <input
          id={`${prefix}-location-description`}
          type="text"
          maxLength={1000}
          className="input-field"
          placeholder={
            isLost
              ? "e.g., Near the rear bench on campus bus route"
              : "e.g., On the covered waiting bench near gate 2"
          }
          value={locationDescription}
          onChange={(e) => onLocationDescriptionChange(e.target.value)}
        />
      </div>

      {/* Interactive Map & Address Search Panel */}
      <div className="rounded-xl border border-slate-200 bg-[#FAF9FE] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <MapPin className="h-4 w-4 text-[#6D28D9]" />
            <span>
              Interactive Map Selection (Optional — click map, search place, or use GPS; never enter
              your home address)
            </span>
          </div>
          <button
            type="button"
            onClick={handleRequestGps}
            disabled={gpsLoading}
            className="btn-secondary px-3 py-1.5 text-xs"
          >
            <LocateFixed className="h-3.5 w-3.5 text-[#6D28D9]" />
            {gpsLoading ? "Locating..." : "Use My Current Location"}
          </button>
        </div>

        {/* Address Search */}
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            aria-label="Search location by address or place name"
            className="input-field flex-1 bg-white"
            placeholder="Search address or landmark (e.g., Central Library, Bus Stand)"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleSearchAddress();
              }
            }}
          />
          <button
            type="button"
            onClick={() => void handleSearchAddress()}
            disabled={searchingAddress || !searchQuery.trim()}
            className="btn-secondary shrink-0 px-4 py-2 text-xs"
          >
            <Search className="h-3.5 w-3.5" />
            {searchingAddress ? "Searching..." : "Search Address"}
          </button>
        </div>

        {searchError && <p className="text-xs text-rose-700">{searchError}</p>}

        {searchResults.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-white p-2 space-y-1">
            <p className="px-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Select a matching place to place pin:
            </p>
            {searchResults.map((cand) => (
              <button
                key={cand.place_id}
                type="button"
                onClick={() => handleSelectSearchCandidate(cand)}
                className="block w-full rounded px-2 py-1.5 text-left text-xs text-slate-700 hover:bg-violet-50 hover:text-[#6D28D9]"
              >
                {cand.display_name}
              </button>
            ))}
          </div>
        )}

        {/* Interactive Leaflet Map */}
        <div
          ref={mapContainerRef}
          data-testid="location-picker-map"
          className="h-60 w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
        />
        <p className="text-[11px] text-slate-500">
          Map data &copy; OpenStreetMap contributors. Click anywhere on the map to place a marker
          and drag it to adjust. Locations are only saved after clicking Confirm Location.
        </p>

        {/* Coordinate Inputs */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor={`${prefix}-latitude`}
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Latitude (-90 to 90)
            </label>
            <input
              id={`${prefix}-latitude`}
              type="number"
              step="any"
              min={-90}
              max={90}
              className="input-field bg-white"
              placeholder="Unset unless confirmed"
              value={draftLat}
              onChange={(e) => handleManualLatChange(e.target.value)}
            />
          </div>
          <div>
            <label
              htmlFor={`${prefix}-longitude`}
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Longitude (-180 to 180)
            </label>
            <input
              id={`${prefix}-longitude`}
              type="number"
              step="any"
              min={-180}
              max={180}
              className="input-field bg-white"
              placeholder="Unset unless confirmed"
              value={draftLon}
              onChange={(e) => handleManualLonChange(e.target.value)}
            />
          </div>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={useApproximateCoords}
            onChange={(e) => handleToggleApproximate(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-slate-300 text-[#6D28D9]"
          />
          <span>Use approximate coordinates only (~1 km area privacy rounding)</span>
        </label>

        {/* Draft / Confirmed Status + Explicit Actions */}
        {(draftAddress || (draftLat && draftLon)) && (
          <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-1">
            <p className="font-semibold text-[#141236]">
              {isConfirmed ? "Confirmed Coordinates:" : "Draft Coordinates (Not Yet Saved):"}
            </p>
            {draftAddress && <p className="text-slate-600">{draftAddress}</p>}
            {draftLat && draftLon && (
              <p className="font-mono text-slate-700">
                Lat: {draftLat}, Lon: {draftLon}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleConfirmLocation}
            className="btn-primary px-4 py-2 text-xs"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Confirm Location
          </button>
          <button
            type="button"
            onClick={handleClearLocation}
            className="btn-secondary px-4 py-2 text-xs"
          >
            <X className="h-3.5 w-3.5" />
            Clear Location
          </button>

          {isConfirmed && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
              Location Confirmed
            </span>
          )}
          {hasUnconfirmedDraft && !isConfirmed && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
              Pending Confirmation (unconfirmed pins will not be saved)
            </span>
          )}
        </div>

        {gpsNotice && <p className="text-xs text-slate-700">{gpsNotice}</p>}
      </div>
    </div>
  );
};
