import React, { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Download, Edit3, Lock, MapPin, QrCode, ShieldAlert } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useOptionalAuth } from "../context/AuthContext";
import { useResolvedRecoveryPoint } from "../hooks/useResolvedRecoveryPoints";
import { recoveryPointService } from "../services/recoveryPointService";
import type { MatchHandoverContext, RecoveryPoint } from "../types";
import { AlertBanner } from "../components/common/AlertBanner";
import { LoadingSkeleton } from "../components/common/LoadingSkeleton";
import {
  LocationAutocompleteInput,
  type LocationSuggestion,
} from "../components/common/LocationAutocompleteInput";
import { LocationMap } from "../components/common/LocationMap";
import {
  RecoveryPointLocationPickerMap,
  validateRecoveryPointCoordinates,
} from "../components/common/RecoveryPointLocationPickerMap";
import { StatusBadge } from "../components/common/StatusBadge";
import { HandoverCoordinationCard } from "../components/matches/HandoverCoordinationCard";
import { parseApiError } from "../utils/error";
import {
  buildRecoveryPointDestinationUrl,
  resolvePublicAppOrigin,
} from "../utils/qr";
import { isValidCoordinatePoint } from "../utils/routing";

export const RecoveryPointDetailPage: React.FC = () => {
  const { pointId } = useParams();
  const numericId = Number(pointId);
  const auth = useOptionalAuth();
  const isAuthenticated = auth?.isAuthenticated ?? false;
  const isAdmin = auth?.user?.role === "admin";

  const [point, setPoint] = useState<RecoveryPoint | null>(null);
  const [handovers, setHandovers] = useState<MatchHandoverContext[]>([]);
  const [confirmingMatchId, setConfirmingMatchId] = useState<number | null>(null);
  const [handoverNotice, setHandoverNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Admin inline Edit Location panel state
  const [editingLocation, setEditingLocation] = useState(false);
  const [editName, setEditName] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [editLandmark, setEditLandmark] = useState("");
  const [editLat, setEditLat] = useState("");
  const [editLon, setEditLon] = useState("");
  const [editNotice, setEditNotice] = useState<{ text: string; key: number } | null>(
    null
  );
  const [adminConfirmedLocation, setAdminConfirmedLocation] = useState(false);
  const [savingLocation, setSavingLocation] = useState(false);

  const { loading: geocodingLoading, resolution: coordResolution } =
    useResolvedRecoveryPoint(point);

  const loadDetails = useCallback(async () => {
    if (!numericId) {
      setError("Invalid recovery point ID.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await recoveryPointService.getById(numericId);
      setPoint(res);
      if (isAuthenticated) {
        const ctxs = await recoveryPointService
          .listHandoverContexts(numericId)
          .catch(() => [] as MatchHandoverContext[]);
        setHandovers(ctxs);
      } else {
        setHandovers([]);
      }
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [numericId, isAuthenticated]);

  useEffect(() => {
    void loadDetails();
  }, [loadDetails]);

  const handleConfirmHandover = async (matchId: number) => {
    if (confirmingMatchId === matchId) return;
    setConfirmingMatchId(matchId);
    setHandoverNotice(null);
    setError(null);
    try {
      const updated = await recoveryPointService.confirmHandover(matchId);
      setHandovers((prev) =>
        prev.map((h) => (h.match_id === updated.match_id ? updated : h))
      );
      setHandoverNotice(
        updated.handover_completed
          ? `Handover completed for Match #${matchId}. Both participants have confirmed recovery.`
          : `Recorded your handover confirmation for Match #${matchId}.`
      );
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setConfirmingMatchId(null);
    }
  };

  const handleDownloadQrSvg = () => {
    if (!point) return;
    const svgEl = document.getElementById(`detail-qr-svg-${point.id}`);
    if (!svgEl) return;
    const serialized = new XMLSerializer().serializeToString(svgEl);
    const blob = new Blob([serialized], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `findit-recovery-point-${point.id}-qr.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const openEditLocation = () => {
    if (!point || !isAdmin) return;
    setEditName(point.name);
    setEditLocation(point.location);
    setEditLandmark(point.landmark || "");
    const hasSaved = isValidCoordinatePoint(point.latitude, point.longitude);
    if (hasSaved) {
      setEditLat(String(point.latitude));
      setEditLon(String(point.longitude));
      setAdminConfirmedLocation(true);
      setEditNotice(null);
    } else if (
      coordResolution?.status === "geocoded" &&
      coordResolution.latitude !== null &&
      coordResolution.longitude !== null
    ) {
      setEditLat(coordResolution.latitude.toFixed(6));
      setEditLon(coordResolution.longitude.toFixed(6));
      setAdminConfirmedLocation(false);
      setEditNotice({
        text: `Candidate from OpenStreetMap (${coordResolution.placeName || point.name}: ${coordResolution.latitude.toFixed(
          4
        )}, ${coordResolution.longitude.toFixed(
          4
        )}). Inspect the map pin and confirm before saving.`,
        key: 1,
      });
    } else {
      setEditLat("");
      setEditLon("");
      setAdminConfirmedLocation(false);
      setEditNotice(null);
    }
    setEditingLocation(true);
    setError(null);
    setHandoverNotice(null);
  };

  const handleEditAutocompleteSelect = (suggestion: LocationSuggestion) => {
    const latStr = suggestion.latitude.toFixed(6);
    const lonStr = suggestion.longitude.toFixed(6);
    setEditLocation(suggestion.fullLabel);
    setEditLat(latStr);
    setEditLon(lonStr);
    setAdminConfirmedLocation(true);
    setEditNotice((prev) => ({
      text: `Selected '${suggestion.placeName}' (${latStr}, ${lonStr}). Click Save Location to persist.`,
      key: (prev?.key ?? 0) + 1,
    }));
  };

  const handleSelectAmbiguousCandidate = (suggestion: LocationSuggestion) => {
    const latStr = suggestion.latitude.toFixed(6);
    const lonStr = suggestion.longitude.toFixed(6);
    setEditLocation(suggestion.fullLabel);
    setEditLat(latStr);
    setEditLon(lonStr);
    setAdminConfirmedLocation(false);
    setEditNotice((prev) => ({
      text: `Previewing candidate '${suggestion.placeName}' (${latStr}, ${lonStr}). Verify the map pin and confirm before saving.`,
      key: (prev?.key ?? 0) + 1,
    }));
  };

  const handleSaveEditedLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!point || !isAdmin || savingLocation) return;

    const coordCheck = validateRecoveryPointCoordinates(editLat, editLon);
    if (!coordCheck.valid || coordCheck.latitude === undefined || coordCheck.longitude === undefined) {
      setError(coordCheck.error || "Enter valid recovery point coordinates.");
      return;
    }
    if (!adminConfirmedLocation) {
      setError("Confirm the map marker and verified coordinates before saving.");
      return;
    }

    setSavingLocation(true);
    setError(null);
    setHandoverNotice(null);
    try {
      const updated = await recoveryPointService.update(point.id, {
        name: editName.trim() || point.name,
        location: editLocation.trim(),
        landmark: editLandmark.trim() || undefined,
        latitude: coordCheck.latitude,
        longitude: coordCheck.longitude,
      });
      setPoint(updated);
      setEditingLocation(false);
      setHandoverNotice(
        `Saved verified coordinates (${updated.latitude.toFixed(4)}, ${updated.longitude.toFixed(4)}) for '${updated.name}'.`
      );
      if (isAuthenticated) {
        const ctxs = await recoveryPointService
          .listHandoverContexts(updated.id)
          .catch(() => [] as MatchHandoverContext[]);
        setHandovers(ctxs);
      }
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setSavingLocation(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl p-6 space-y-4">
        <LoadingSkeleton lines={5} />
      </div>
    );
  }

  if (!point) {
    return (
      <div className="mx-auto max-w-3xl p-6 space-y-4">
        <Link
          to={isAuthenticated ? "/recovery-points" : "/login"}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#6D28D9]"
        >
          <ArrowLeft className="h-4 w-4" />
          {isAuthenticated ? "Back to Recovery Points" : "Go to Login"}
        </Link>
        <AlertBanner variant="error" message={error || "Recovery point not found."} />
      </div>
    );
  }

  const originResolution = resolvePublicAppOrigin();
  const destResolution = buildRecoveryPointDestinationUrl(
    point.id,
    originResolution.origin || "",
    { fallbackBackendUrl: point.qr_destination_url }
  );
  const scanDestination = destResolution.url;
  const canonicalPayload = `findit://recovery-points/${point.id}`;

  const hasSavedValidCoords = isValidCoordinatePoint(point.latitude, point.longitude);
  const displayLat = hasSavedValidCoords
    ? point.latitude
    : coordResolution?.status === "geocoded"
    ? coordResolution.latitude
    : null;
  const displayLon = hasSavedValidCoords
    ? point.longitude
    : coordResolution?.status === "geocoded"
    ? coordResolution.longitude
    : null;
  const isUsingGeocodedFallback =
    !hasSavedValidCoords &&
    displayLat !== null &&
    displayLon !== null &&
    coordResolution?.status === "geocoded";

  return (
    <div className="mx-auto max-w-4xl p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={isAuthenticated ? "/recovery-points" : "/login"}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#6D28D9]"
        >
          <ArrowLeft className="h-4 w-4" />
          {isAuthenticated ? "Back to Recovery Points" : "Sign In to FindIt AI"}
        </Link>
        <div className="flex items-center gap-2">
          <StatusBadge value={point.is_active ? "active" : "closed"} />
          {point.is_synthetic_demo && (
            <span className="rounded bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">
              DEMO DATA
            </span>
          )}
        </div>
      </div>

      {error && <AlertBanner variant="error" message={error} />}
      {handoverNotice && <AlertBanner variant="success" message={handoverNotice} />}

      {/* Public Recovery Desk Details (safe on unauthenticated QR scan) */}
      <div className="card grid gap-6 md:grid-cols-3">
        <div className="md:col-span-2 space-y-3">
          <p className="text-xs font-bold uppercase tracking-wider text-[#6D28D9]">
            Public Recovery Desk Information
          </p>
          <h1 className="text-2xl font-bold text-[#141236]">{point.name}</h1>
          <p className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
            <MapPin className="h-4 w-4 text-[#6D28D9]" />
            {point.location}
          </p>
          {point.description && (
            <p className="text-sm text-slate-600">{point.description}</p>
          )}
          {hasSavedValidCoords ? (
            <p className="text-xs text-slate-500">
              Coordinates: {point.latitude.toFixed(4)}, {point.longitude.toFixed(4)}
            </p>
          ) : isUsingGeocodedFallback && displayLat !== null && displayLon !== null ? (
            <p className="text-xs text-amber-800">
              Saved coordinates invalid ({point.latitude.toFixed(4)},{" "}
              {point.longitude.toFixed(4)}) &bull; OpenStreetMap geocoded:{" "}
              <strong>
                {displayLat.toFixed(4)}, {displayLon.toFixed(4)}
              </strong>
              {coordResolution?.placeName ? ` (${coordResolution.placeName})` : ""}
            </p>
          ) : (
            <p className="text-xs text-amber-800">
              Saved coordinates invalid or missing ({point.latitude.toFixed(4)},{" "}
              {point.longitude.toFixed(4)}).
            </p>
          )}
          {isAdmin && (
            <div className="pt-1">
              <button
                type="button"
                onClick={openEditLocation}
                className="btn-secondary text-xs"
              >
                <Edit3 className="h-3.5 w-3.5 text-[#6D28D9]" />
                Edit Location
              </button>
            </div>
          )}

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <p className="flex items-center gap-1.5 font-bold">
              <ShieldAlert className="h-4 w-4" />
              Handover &amp; Verification Notice
            </p>
            <p className="mt-1">
              Scanning this Recovery Point QR code displays public recovery desk details only. It
              does not automatically verify item ownership or mark an item as recovered —
              explicit confirmation from both Finder and Item Owner is required.
            </p>
          </div>
        </div>

        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-[#FAF9FE] p-4 text-center space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#141236]">
            <QrCode className="h-4 w-4 text-[#6D28D9]" />
            Recovery Point QR
          </div>
          {scanDestination ? (
            <>
              <QRCodeSVG
                id={`detail-qr-svg-${point.id}`}
                value={scanDestination}
                size={136}
              />
              <div className="space-y-1 text-[11px] text-slate-600 break-all">
                <p className="font-mono">{scanDestination}</p>
                <p className="font-mono text-slate-400">ID: {canonicalPayload}</p>
              </div>
              <button
                type="button"
                onClick={handleDownloadQrSvg}
                className="btn-secondary w-full text-xs"
              >
                <Download className="h-3.5 w-3.5" />
                Download QR Code
              </button>
            </>
          ) : (
            <AlertBanner
              variant="warning"
              message={
                destResolution.error ||
                originResolution.error ||
                "Configure VITE_PUBLIC_APP_URL to render QR code."
              }
            />
          )}
        </div>
      </div>

      {isAdmin && editingLocation && (
        <form onSubmit={handleSaveEditedLocation} className="card space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#141236]">
              Edit Recovery Point Location (Admin)
            </h2>
            <button
              type="button"
              onClick={() => setEditingLocation(false)}
              className="text-xs font-semibold text-slate-600 hover:underline"
            >
              Cancel
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              required
              aria-label="Recovery point name"
              className="input-field"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
            />
            <LocationAutocompleteInput
              required
              ariaLabel="Recovery point location"
              value={editLocation}
              onChange={setEditLocation}
              onSelectSuggestion={handleEditAutocompleteSelect}
            />
            <input
              type="number"
              step="any"
              required
              aria-label="Recovery point latitude"
              className="input-field"
              value={editLat}
              onChange={(e) => setEditLat(e.target.value)}
            />
            <input
              type="number"
              step="any"
              required
              aria-label="Recovery point longitude"
              className="input-field"
              value={editLon}
              onChange={(e) => setEditLon(e.target.value)}
            />
          </div>
          <RecoveryPointLocationPickerMap
            latitude={editLat}
            longitude={editLon}
            externalSelectionNotice={editNotice}
            onCoordinatesChange={(latVal, lonVal) => {
              setEditLat(latVal);
              setEditLon(lonVal);
              setAdminConfirmedLocation(true);
            }}
          />
          {coordResolution?.candidates &&
            coordResolution.candidates.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs space-y-2">
                <p className="font-bold text-amber-900">
                  OpenStreetMap Candidates (Select to preview on map):
                </p>
                <div className="flex flex-wrap gap-2">
                  {coordResolution.candidates.map((cand) => (
                    <button
                      key={cand.id}
                      type="button"
                      onClick={() => handleSelectAmbiguousCandidate(cand)}
                      className="rounded-md border border-amber-300 bg-white px-2.5 py-1.5 text-left text-[11px] font-medium text-[#141236] hover:bg-amber-100"
                    >
                      <span className="font-semibold">{cand.placeName}</span>{" "}
                      <span className="text-slate-500">
                        ({cand.latitude.toFixed(4)}, {cand.longitude.toFixed(4)})
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          <input
            type="text"
            aria-label="Recovery point landmark"
            placeholder="Landmark (optional)"
            className="input-field"
            value={editLandmark}
            onChange={(e) => setEditLandmark(e.target.value)}
          />
          <label className="flex items-start gap-2 rounded-lg border border-violet-200 bg-violet-50/60 p-3 text-xs text-[#141236]">
            <input
              type="checkbox"
              checked={adminConfirmedLocation}
              onChange={(e) => setAdminConfirmedLocation(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              I confirm that the selected address and map pin accurately match this physical
              recovery point.
            </span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={savingLocation || !adminConfirmedLocation}
              className="btn-primary text-xs"
            >
              {savingLocation ? "Saving..." : "Save Location"}
            </button>
            <button
              type="button"
              onClick={() => setEditingLocation(false)}
              className="btn-secondary text-xs"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Private Handover Coordination: strictly requires authenticated match participation */}
      <section className="card space-y-4">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-[#6D28D9]" />
          <h2 className="text-base font-bold text-[#141236]">
            Participant Handover Coordination
          </h2>
        </div>

        {!isAuthenticated ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-[#FAF9FE] p-4 text-xs text-slate-700">
            <p>
              Private handover details are restricted to authenticated match participants (Item
              Owner and Finder). Sign in to coordinate or confirm handover at this desk.
            </p>
            <Link to="/login" className="btn-primary text-xs">
              Sign In for Handover Details
            </Link>
          </div>
        ) : handovers.length === 0 ? (
          <p className="text-xs text-slate-600">
            No private handover matches associated with your account at this recovery point.
          </p>
        ) : (
          <div className="space-y-4">
            {handovers.map((h) => (
              <HandoverCoordinationCard
                key={h.match_id}
                userRole={h.user_role}
                confirming={confirmingMatchId === h.match_id}
                onConfirmHandover={() => handleConfirmHandover(h.match_id)}
                data={{
                  matchId: h.match_id,
                  pointName: h.selected_recovery_point?.name || point.name,
                  pointLocation: h.selected_recovery_point?.location || point.location,
                  pointLatitude:
                    h.selected_recovery_point &&
                    isValidCoordinatePoint(
                      h.selected_recovery_point.latitude,
                      h.selected_recovery_point.longitude
                    )
                      ? h.selected_recovery_point.latitude
                      : displayLat,
                  pointLongitude:
                    h.selected_recovery_point &&
                    isValidCoordinatePoint(
                      h.selected_recovery_point.latitude,
                      h.selected_recovery_point.longitude
                    )
                      ? h.selected_recovery_point.longitude
                      : displayLon,
                  isSyntheticDemo:
                    h.selected_recovery_point?.is_synthetic_demo ?? point.is_synthetic_demo,
                  mutuallyAgreed: h.mutually_agreed,
                  handoverStatus: h.handover_status || "proposed",
                  matchStatus: h.match_status,
                  ownerParticipant: h.owner_participant,
                  finderParticipant: h.finder_participant,
                  ownerHandoverConfirmed: h.owner_handover_confirmed,
                  finderHandoverConfirmed: h.finder_handover_confirmed,
                  handoverCompleted: h.handover_completed,
                }}
              />
            ))}
          </div>
        )}
      </section>

      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[#141236]">
            Recovery Point Location (OpenStreetMap)
          </h2>
          {isUsingGeocodedFallback && (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
              Geocoded from OpenStreetMap
            </span>
          )}
        </div>

        {geocodingLoading && !hasSavedValidCoords && (
          <AlertBanner
            variant="info"
            message="Resolving OpenStreetMap location from the saved recovery point address and name..."
          />
        )}

        {isUsingGeocodedFallback && coordResolution?.message && (
          <AlertBanner
            variant="warning"
            message={`${coordResolution.message} Saved database coordinates (${point.latitude.toFixed(
              4
            )}, ${point.longitude.toFixed(
              4
            )}) appear invalid — an authorized admin should update them via Edit Location.`}
          />
        )}

        {!geocodingLoading &&
          !hasSavedValidCoords &&
          (coordResolution?.status === "ambiguous" ||
            coordResolution?.status === "not_found" ||
            coordResolution?.status === "error") && (
            <AlertBanner
              variant="warning"
              message={
                coordResolution.message ||
                "No matching location was returned by OpenStreetMap geocoding for this address."
              }
            />
          )}

        <LocationMap
          points={
            displayLat !== null && displayLon !== null
              ? [
                  {
                    label: point.name,
                    locationName:
                      isUsingGeocodedFallback && coordResolution?.address
                        ? `${point.location} — ${coordResolution.address}`
                        : point.location,
                    latitude: displayLat,
                    longitude: displayLon,
                    role: "recovery",
                    isApproximate: isUsingGeocodedFallback,
                  },
                ]
              : []
          }
          heightClass="h-72"
        />
      </section>
    </div>
  );
};
