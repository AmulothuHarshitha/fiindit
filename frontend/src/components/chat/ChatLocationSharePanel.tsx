import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { CheckCircle2, LocateFixed, MapPin, Navigation, Send, X } from "lucide-react";
import type { ChatLocationSource, ChatRecoveryPointRef } from "../../types";

interface ChatLocationSharePanelProps {
  recoveryPoint?: ChatRecoveryPointRef | null;
  sending: boolean;
  onShareLocation: (payload: {
    latitude: number;
    longitude: number;
    location_label: string;
    location_source: ChatLocationSource;
    explicit_location_consent: boolean;
    content: string;
  }) => Promise<void>;
  onShareRecoveryPoint: (pointId: number) => Promise<void>;
  onClose: () => void;
}

export const ChatLocationSharePanel: React.FC<ChatLocationSharePanelProps> = ({
  recoveryPoint,
  sending,
  onShareLocation,
  onShareRecoveryPoint,
  onClose,
}) => {
  const [draftLat, setDraftLat] = useState<string>("");
  const [draftLon, setDraftLon] = useState<string>("");
  const [draftSource, setDraftSource] = useState<ChatLocationSource>("manual_map");
  const [locationLabel, setLocationLabel] = useState<string>("");
  const [caption, setCaption] = useState<string>("");
  const [consentChecked, setConsentChecked] = useState<boolean>(false);
  const [gpsLoading, setGpsLoading] = useState<boolean>(false);
  const [gpsMessage, setGpsMessage] = useState<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);

  const initialCenterLat =
    typeof recoveryPoint?.latitude === "number" ? recoveryPoint.latitude : 16.2334;
  const initialCenterLon =
    typeof recoveryPoint?.longitude === "number" ? recoveryPoint.longitude : 80.5509;

  const placePin = (lat: number, lon: number, source: ChatLocationSource) => {
    setDraftLat(lat.toFixed(5));
    setDraftLon(lon.toFixed(5));
    setDraftSource(source);

    const map = mapRef.current;
    if (!map) return;
    try {
      if (markerRef.current) {
        markerRef.current.setLatLng([lat, lon]);
      } else {
        markerRef.current = L.marker([lat, lon], { draggable: true }).addTo(map);
        markerRef.current.on("dragend", () => {
          const pos = markerRef.current?.getLatLng();
          if (pos) {
            setDraftLat(pos.lat.toFixed(5));
            setDraftLon(pos.lng.toFixed(5));
            setDraftSource("manual_map");
          }
        });
      }
      map.setView([lat, lon], Math.max(map.getZoom(), 15));
    } catch {
      // Headless DOM safety
    }
  };

  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el) return;

    try {
      const map = L.map(el, {
        center: [initialCenterLat, initialCenterLon],
        zoom: 15,
        scrollWheelZoom: false,
      });
      mapRef.current = map;

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
      }).addTo(map);

      map.on("click", (ev: L.LeafletMouseEvent) => {
        placePin(ev.latlng.lat, ev.latlng.lng, "manual_map");
        setGpsMessage("Map pin placed. Check the consent box and confirm to share.");
      });
    } catch {
      // Headless DOM guard
    }

    return () => {
      if (mapRef.current) {
        try {
          mapRef.current.remove();
        } catch {
          // Headless DOM cleanup guard
        }
        mapRef.current = null;
        markerRef.current = null;
      }
    };
  }, [initialCenterLat, initialCenterLon]);

  // Never request GPS automatically; only triggered on explicit button click.
  const handleRequestGps = () => {
    if (gpsLoading) return;
    if (!("geolocation" in navigator)) {
      setGpsMessage(
        "Browser geolocation is unavailable. Click on the map or enter coordinates manually."
      );
      return;
    }
    setGpsLoading(true);
    setGpsMessage("Requesting browser GPS permission...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLoading(false);
        placePin(pos.coords.latitude, pos.coords.longitude, "gps_explicit");
        setGpsMessage(
          "GPS position staged. Review your coordinates, confirm consent, and send."
        );
      },
      () => {
        setGpsLoading(false);
        setGpsMessage(
          "GPS permission denied or unavailable. Click the map to select a meeting point manually."
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const hasValidDraft =
    draftLat.trim() !== "" &&
    draftLon.trim() !== "" &&
    Number.isFinite(Number(draftLat)) &&
    Number.isFinite(Number(draftLon)) &&
    !(Number(draftLat) === 0 && Number(draftLon) === 0);

  const handleConfirmSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasValidDraft || !consentChecked || sending) return;
    await onShareLocation({
      latitude: Number(draftLat),
      longitude: Number(draftLon),
      location_label: locationLabel.trim() || "Shared handover coordinate",
      location_source: draftSource,
      explicit_location_consent: true,
      content:
        caption.trim() ||
        `Shared ${
          draftSource === "gps_explicit" ? "current GPS" : "selected map"
        } location${locationLabel.trim() ? `: ${locationLabel.trim()}` : "."}`,
    });
  };

  return (
    <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-[#6D28D9]" />
          <h3 className="text-sm font-bold text-[#141236]">
            Explicit Location Coordination
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close location share panel"
          className="rounded p-1 text-slate-500 hover:bg-slate-200/60"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <p className="text-xs text-slate-600">
        Your live location is never shared automatically. Click on the OpenStreetMap below, or click{" "}
        <strong>Share Current GPS Location</strong>, then explicitly confirm before sending.
      </p>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={gpsLoading || sending}
          onClick={handleRequestGps}
          className="btn-secondary text-xs"
        >
          <LocateFixed className="h-3.5 w-3.5" />
          {gpsLoading ? "Locating..." : "Use My Current GPS Location"}
        </button>

        {recoveryPoint && (recoveryPoint.id > 0 || (typeof recoveryPoint.latitude === "number" && typeof recoveryPoint.longitude === "number")) && (
          <button
            type="button"
            disabled={sending}
            onClick={() => {
              if (
                (recoveryPoint.is_participant_proposed || recoveryPoint.id === 0) &&
                typeof recoveryPoint.latitude === "number" &&
                typeof recoveryPoint.longitude === "number"
              ) {
                void onShareLocation({
                  latitude: recoveryPoint.latitude,
                  longitude: recoveryPoint.longitude,
                  location_label: `${recoveryPoint.name} (${recoveryPoint.location})`,
                  location_source: "recovery_point",
                  explicit_location_consent: true,
                  content: `Shared agreed handover meeting location: ${recoveryPoint.name} — ${recoveryPoint.location}`,
                });
                return;
              }
              void onShareRecoveryPoint(recoveryPoint.id);
            }}
            className="btn-secondary text-xs"
          >
            <Navigation className="h-3.5 w-3.5 text-[#10B981]" />
            {recoveryPoint.is_participant_proposed
              ? "Send Agreed Meeting Location Map Link"
              : "Send Agreed Recovery Point Map Link"}
          </button>
        )}
      </div>

      {gpsMessage && (
        <p className="rounded border border-violet-200 bg-white px-2.5 py-1.5 text-xs text-slate-700">
          {gpsMessage}
        </p>
      )}

      <div
        ref={mapContainerRef}
        data-testid="chat-location-picker-map"
        className="h-48 w-full rounded-lg border border-slate-300 bg-slate-100"
      />

      <form onSubmit={handleConfirmSend} className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-3">
          <input
            type="number"
            step="any"
            aria-label="Shared latitude"
            placeholder="Latitude (e.g. 16.2334)"
            className="input-field text-xs"
            value={draftLat}
            onChange={(e) => {
              setDraftLat(e.target.value);
              setDraftSource("manual_map");
            }}
          />
          <input
            type="number"
            step="any"
            aria-label="Shared longitude"
            placeholder="Longitude (e.g. 80.5509)"
            className="input-field text-xs"
            value={draftLon}
            onChange={(e) => {
              setDraftLon(e.target.value);
              setDraftSource("manual_map");
            }}
          />
          <input
            type="text"
            aria-label="Nearby landmark label"
            placeholder="Label (e.g. Main entrance)"
            className="input-field text-xs"
            value={locationLabel}
            onChange={(e) => setLocationLabel(e.target.value)}
          />
        </div>

        <input
          type="text"
          aria-label="Location note"
          placeholder="Optional note (e.g. I am standing near the main gate)"
          className="input-field text-xs"
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
        />

        <label className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={consentChecked}
            onChange={(e) => setConsentChecked(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            I explicitly consent to share this single selected coordinate in this private match
            conversation for handover coordination.
          </span>
        </label>

        <div className="flex justify-end gap-2">
          <button
            type="submit"
            disabled={!hasValidDraft || !consentChecked || sending}
            className="btn-primary text-xs"
          >
            {sending ? (
              "Sending..."
            ) : (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" />
                <Send className="h-3.5 w-3.5" />
                Confirm &amp; Share Location
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
