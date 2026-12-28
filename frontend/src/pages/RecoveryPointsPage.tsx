import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Calendar,
  Camera,
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  Handshake,
  MapPin,
  MessageSquare,
  Plus,
  QrCode,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useAuth } from "../context/AuthContext";
import { useRealtimeSync } from "../hooks/useRealtimeSync";
import { useResolvedRecoveryPointsMap } from "../hooks/useResolvedRecoveryPoints";
import { chatService } from "../services/chatService";
import { recoveryPointService } from "../services/recoveryPointService";
import type { MatchHandoverContext, RecoveryPoint } from "../types";
import { AlertBanner } from "../components/common/AlertBanner";
import { EmptyState } from "../components/common/EmptyState";
import { LoadingSkeleton } from "../components/common/LoadingSkeleton";
import { LocationMap, type MapMarkerPoint } from "../components/common/LocationMap";
import {
  LocationAutocompleteInput,
  type LocationSuggestion,
} from "../components/common/LocationAutocompleteInput";
import {
  RecoveryPointLocationPickerMap,
  validateRecoveryPointCoordinates,
} from "../components/common/RecoveryPointLocationPickerMap";
import { QrScannerModal } from "../components/common/QrScannerModal";
import { StatusBadge } from "../components/common/StatusBadge";
import { HandoverCoordinationCard } from "../components/matches/HandoverCoordinationCard";
import { parseApiError } from "../utils/error";
import {
  buildRecoveryPointDestinationUrl,
  resolvePublicAppOrigin,
} from "../utils/qr";
import { isValidCoordinatePoint } from "../utils/routing";

function toLocalDateTimeInput(iso?: string | null): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

function isValidCoordinatePair(latRaw: string, lonRaw: string): string | null {
  return validateRecoveryPointCoordinates(latRaw, lonRaw).error;
}

export const RecoveryPointsPage: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedMatchId = Number(searchParams.get("matchId") || "0");
  const [scannerOpen, setScannerOpen] = useState(false);

  const [points, setPoints] = useState<RecoveryPoint[]>([]);
  const [handovers, setHandovers] = useState<MatchHandoverContext[]>([]);
  const [activeMatchId, setActiveMatchId] = useState<number>(requestedMatchId || 0);
  const [selectedPointId, setSelectedPointId] = useState<string>("");
  const [savingSelection, setSavingSelection] = useState(false);
  const [confirmingHandover, setConfirmingHandover] = useState(false);
  const [scheduledInput, setScheduledInput] = useState("");
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [chatUnreadByMatch, setChatUnreadByMatch] = useState<Record<number, number>>({});

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Admin create / edit configurable recovery point form
  const [editingPointId, setEditingPointId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [landmark, setLandmark] = useState("");
  const [description, setDescription] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [selectionNotice, setSelectionNotice] = useState<{
    text: string;
    key: number;
  } | null>(null);
  const [isSyntheticDemo, setIsSyntheticDemo] = useState(true);
  const [savingPoint, setSavingPoint] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [pts, ctxs] = await Promise.all([
        recoveryPointService.list(),
        recoveryPointService.listHandoverContexts().catch(() => [] as MatchHandoverContext[]),
      ]);
      setPoints(pts);
      setHandovers(ctxs);
      if (ctxs.length > 0) {
        const isApprovedMatch = (c: MatchHandoverContext) =>
          c.match_status === "verified" || c.match_status === "manual_approved";
        const awaitingVerifiedConfirmation = ctxs.find(
          (c) =>
            isApprovedMatch(c) &&
            c.selected_recovery_point &&
            !c.mutually_agreed &&
            c.proposed_by_role &&
            c.proposed_by_role !== c.user_role
        );
        const awaitingMyConfirmation = ctxs.find(
          (c) =>
            c.selected_recovery_point &&
            !c.mutually_agreed &&
            c.proposed_by_role &&
            c.proposed_by_role !== c.user_role
        );
        const chosen =
          ctxs.find((c) => c.match_id === requestedMatchId) ||
          ctxs.find((c) => c.match_id === activeMatchId) ||
          awaitingVerifiedConfirmation ||
          ctxs.find((c) => isApprovedMatch(c)) ||
          awaitingMyConfirmation ||
          ctxs.find((c) => c.selected_recovery_point) ||
          ctxs[0];
        setActiveMatchId(chosen.match_id);
        setSelectedPointId(
          chosen.selected_recovery_point
            ? String(chosen.selected_recovery_point.id)
            : ""
        );
        setScheduledInput(toLocalDateTimeInput(chosen.scheduled_handover_at));
      }
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [requestedMatchId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const silentRefreshHandovers = useCallback(async () => {
    try {
      const ctxs = await Promise.resolve(
        recoveryPointService.listHandoverContexts()
      ).catch(() => null);
      if (!ctxs) return;
      setHandovers(ctxs);
      if (ctxs.length > 0 && activeMatchId === 0) {
        const chosen =
          ctxs.find((c) => c.match_id === requestedMatchId) ||
          ctxs.find(
            (c) =>
              c.selected_recovery_point &&
              !c.mutually_agreed &&
              c.proposed_by_role &&
              c.proposed_by_role !== c.user_role
          ) ||
          ctxs[0];
        setActiveMatchId(chosen.match_id);
        if (chosen.selected_recovery_point) {
          setSelectedPointId(String(chosen.selected_recovery_point.id));
        }
      }
    } catch {
      // Keep existing state safely on network failure
    }
  }, [activeMatchId, requestedMatchId]);

  const refreshChatUnread = useCallback(async () => {
    if (typeof chatService?.getUnreadCount !== "function") return;
    try {
      const res = await Promise.resolve(chatService.getUnreadCount()).catch(() => null);
      if (res?.by_match) setChatUnreadByMatch(res.by_match);
    } catch {
      // Safe fallback
    }
  }, []);

  useEffect(() => {
    void refreshChatUnread();
  }, [refreshChatUnread]);

  useRealtimeSync({
    matchId: activeMatchId || undefined,
    onHandoverUpdate: silentRefreshHandovers,
    onChatUpdate: refreshChatUnread,
  });

  const activeHandover =
    handovers.find((h) => h.match_id === activeMatchId) || null;

  const recoveryPointsToResolve = React.useMemo(() => {
    const list = [...points];
    if (
      activeHandover?.selected_recovery_point &&
      !list.some((p) => p.id === activeHandover.selected_recovery_point!.id)
    ) {
      list.push(activeHandover.selected_recovery_point);
    }
    return list;
  }, [points, activeHandover?.selected_recovery_point]);

  const resolvedPointsMap = useResolvedRecoveryPointsMap(recoveryPointsToResolve);

  const eligiblePoints = React.useMemo(
    () =>
      points.filter(
        (pt) =>
          pt.is_active &&
          pt.has_valid_coordinates !== false &&
          isValidCoordinatePoint(pt.latitude, pt.longitude)
      ),
    [points]
  );

  const unavailablePoints = React.useMemo(
    () =>
      points.filter(
        (pt) =>
          !pt.is_active ||
          pt.has_valid_coordinates === false ||
          !isValidCoordinatePoint(pt.latitude, pt.longitude)
      ),
    [points]
  );

  const handleMatchSwitch = (newMatchId: number) => {
    setActiveMatchId(newMatchId);
    const ctx = handovers.find((h) => h.match_id === newMatchId);
    if (ctx?.selected_recovery_point) {
      setSelectedPointId(String(ctx.selected_recovery_point.id));
    } else {
      setSelectedPointId("");
    }
    setScheduledInput(toLocalDateTimeInput(ctx?.scheduled_handover_at));
  };

  const handleSelectHandoverPoint = async (pointIdToUse?: number) => {
    if (!activeHandover || savingSelection) return;
    const rpId = pointIdToUse ?? Number(selectedPointId);
    if (!rpId) {
      setError("Please select an eligible recovery point first.");
      return;
    }
    const targetPoint = points.find((pt) => pt.id === rpId);
    if (
      targetPoint &&
      (!targetPoint.is_active ||
        targetPoint.has_valid_coordinates === false ||
        !isValidCoordinatePoint(targetPoint.latitude, targetPoint.longitude))
    ) {
      setError(
        targetPoint.unavailable_reason ||
          `Recovery point '${targetPoint.name}' cannot be selected because its saved coordinates are missing or invalid. An administrator must edit its location first.`
      );
      return;
    }
    setSavingSelection(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const updated = await recoveryPointService.selectHandoverPoint(
        activeHandover.match_id,
        rpId
      );
      setHandovers((prev) =>
        prev.map((h) => (h.match_id === updated.match_id ? updated : h))
      );
      setSelectedPointId(String(rpId));
      setSuccessMsg(
        updated.mutually_agreed
          ? `Handover Location Confirmed for Match #${updated.match_id} at '${updated.selected_recovery_point?.name}'. Both participants have been notified.`
          : `Proposed '${updated.selected_recovery_point?.name}' as the safe handover point for Match #${updated.match_id}. Waiting for the other party to confirm.`
      );
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setSavingSelection(false);
    }
  };

  const handleConfirmActiveHandover = async () => {
    if (!activeHandover || confirmingHandover) return;
    setConfirmingHandover(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const updated = await recoveryPointService.confirmHandover(activeHandover.match_id);
      setHandovers((prev) =>
        prev.map((h) => (h.match_id === updated.match_id ? updated : h))
      );
      setSuccessMsg(
        updated.handover_completed
          ? `Handover completed for Match #${updated.match_id}! Both Finder and Item Owner have confirmed recovery.`
          : `Recorded your handover confirmation for Match #${updated.match_id}. Waiting for counterparty confirmation.`
      );
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setConfirmingHandover(false);
    }
  };

  const handleUpdateSchedule = async () => {
    if (!activeHandover || savingSchedule) return;
    if (!scheduledInput.trim()) {
      setError("Please select a date and time for the handover schedule.");
      return;
    }
    const parsed = new Date(scheduledInput);
    if (Number.isNaN(parsed.getTime())) {
      setError("Invalid handover date/time.");
      return;
    }
    setSavingSchedule(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const updated = await recoveryPointService.updateSchedule(
        activeHandover.match_id,
        parsed.toISOString()
      );
      setHandovers((prev) =>
        prev.map((h) => (h.match_id === updated.match_id ? updated : h))
      );
      setSuccessMsg(
        updated.schedule_confirmed
          ? `Handover schedule confirmed for Match #${updated.match_id}. Both participants have been notified.`
          : `Proposed handover time for Match #${updated.match_id}. Waiting for counterparty confirmation before marking it confirmed.`
      );
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setSavingSchedule(false);
    }
  };

  const resetAdminForm = () => {
    setEditingPointId(null);
    setName("");
    setLocation("");
    setLandmark("");
    setDescription("");
    setLatitude("");
    setLongitude("");
    setSelectionNotice(null);
    setIsSyntheticDemo(true);
  };

  const handleAutocompleteSelect = (suggestion: LocationSuggestion) => {
    const latStr = suggestion.latitude.toFixed(6);
    const lonStr = suggestion.longitude.toFixed(6);
    setLocation(suggestion.fullLabel);
    setLatitude(latStr);
    setLongitude(lonStr);
    setError(null);
    setSelectionNotice((prev) => ({
      text: `Selected '${suggestion.placeName}' (${latStr}, ${lonStr}). Map marker and coordinates updated.`,
      key: (prev?.key ?? 0) + 1,
    }));
  };

  const startEditPoint = (pt: RecoveryPoint) => {
    setEditingPointId(pt.id);
    setName(pt.name);
    setLocation(pt.location);
    setLandmark(pt.landmark || "");
    setDescription(pt.description || "");
    setLatitude(String(pt.latitude));
    setLongitude(String(pt.longitude));
    setIsSyntheticDemo(pt.is_synthetic_demo);
    setError(null);
    setSuccessMsg(null);
  };

  const handleSavePoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPoint) return;

    const coordErr = isValidCoordinatePair(latitude, longitude);
    if (coordErr) {
      setError(coordErr);
      return;
    }

    setSavingPoint(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const payload = {
        name: name.trim(),
        location: location.trim(),
        landmark: landmark.trim() || undefined,
        description: description.trim() || undefined,
        latitude: Number(latitude),
        longitude: Number(longitude),
        is_active: true,
        is_synthetic_demo: isSyntheticDemo,
      };
      if (editingPointId !== null) {
        const updated = await recoveryPointService.update(editingPointId, payload);
        setSuccessMsg(`Updated recovery point '${updated.name}' with verified coordinates.`);
      } else {
        const created = await recoveryPointService.create(payload);
        setSuccessMsg(`Created recovery point '${created.name}'.`);
      }
      resetAdminForm();
      await loadAll();
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setSavingPoint(false);
    }
  };

  const resolvedDefault = resolvePublicAppOrigin();
  const defaultOrigin = resolvedDefault.origin || "";
  const [qrBaseUrl, setQrBaseUrl] = useState(defaultOrigin);

  const resolvePointDestination = (pt: RecoveryPoint) =>
    buildRecoveryPointDestinationUrl(pt.id, qrBaseUrl, {
      fallbackBackendUrl: pt.qr_destination_url,
    });

  const handleDownloadQr = (pointId: number) => {
    const svgEl = document.getElementById(`qr-svg-${pointId}`);
    if (!svgEl) return;
    const serialized = new XMLSerializer().serializeToString(svgEl);
    const blob = new Blob([serialized], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `findit-recovery-point-${pointId}-qr.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleGenerateQr = async (pointId: number) => {
    setError(null);
    setSuccessMsg(null);
    const checked = buildRecoveryPointDestinationUrl(pointId, qrBaseUrl);
    if (!checked.url) {
      setError(
        checked.error ||
          "Please configure a valid public QR base URL (https:// required in production)."
      );
      return;
    }
    try {
      const qr = await recoveryPointService.generateQr(
        pointId,
        qrBaseUrl.trim() || undefined
      );
      setSuccessMsg(`QR generated for point #${pointId}: ${qr.qr_destination_url}`);
      await loadAll();
    } catch (err) {
      setError(parseApiError(err).message);
    }
  };

  // Build map markers clearly distinguishing Lost Item Location, Found Item Location, and Recovery Point(s)
  const mapPoints: MapMarkerPoint[] = [];
  if (activeHandover) {
    const lost = activeHandover.lost_location;
    if (
      lost.approximate_latitude !== null &&
      lost.approximate_latitude !== undefined &&
      lost.approximate_longitude !== null &&
      lost.approximate_longitude !== undefined
    ) {
      mapPoints.push({
        label: "Lost Item Location",
        locationName: lost.location_name || "Reported lost location",
        latitude: lost.approximate_latitude,
        longitude: lost.approximate_longitude,
        role: "lost",
        isApproximate: lost.is_approximate,
      });
    }

    const found = activeHandover.found_location;
    if (
      found.approximate_latitude !== null &&
      found.approximate_latitude !== undefined &&
      found.approximate_longitude !== null &&
      found.approximate_longitude !== undefined
    ) {
      mapPoints.push({
        label: "Found Item Location",
        locationName: found.location_name || "Reported found location",
        latitude: found.approximate_latitude,
        longitude: found.approximate_longitude,
        role: "found",
        isApproximate: found.is_approximate,
      });
    }

    if (activeHandover.selected_recovery_point) {
      const rp = activeHandover.selected_recovery_point;
      const savedOk = isValidCoordinatePoint(rp.latitude, rp.longitude);
      const geo = !savedOk ? resolvedPointsMap[String(rp.id)] : undefined;
      const rpLat = savedOk ? rp.latitude : geo?.latitude ?? null;
      const rpLon = savedOk ? rp.longitude : geo?.longitude ?? null;
      if (rpLat !== null && rpLon !== null) {
        mapPoints.push({
          label: `Selected Recovery Point: ${rp.name}`,
          locationName: rp.location,
          latitude: rpLat,
          longitude: rpLon,
          role: "recovery",
          isApproximate: !savedOk,
        });
      }
    }
  } else {
    points.forEach((pt) => {
      const savedOk = isValidCoordinatePoint(pt.latitude, pt.longitude);
      const geo = !savedOk ? resolvedPointsMap[String(pt.id)] : undefined;
      const ptLat = savedOk ? pt.latitude : geo?.latitude ?? null;
      const ptLon = savedOk ? pt.longitude : geo?.longitude ?? null;
      if (ptLat !== null && ptLon !== null) {
        mapPoints.push({
          label: pt.name,
          locationName: pt.location,
          latitude: ptLat,
          longitude: ptLon,
          role: "recovery",
          isApproximate: !savedOk,
        });
      }
    });
  }

  const anySyntheticOnMap =
    activeHandover?.selected_recovery_point?.is_synthetic_demo ??
    points.some((p) => p.is_synthetic_demo);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#141236]">
            Recovery Points &amp; Handover Coordination
          </h1>
          <p className="text-sm text-slate-600">
            Compare actual lost and found item locations separately, agree on a safe handover
            point with verified coordinates, and generate non-PII QR recovery codes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setScannerOpen(true)}
          className="btn-primary shrink-0 text-xs"
        >
          <Camera className="h-4 w-4" />
          Scan Recovery Point QR
        </button>
      </div>

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanSuccess={(routePath) => navigate(routePath)}
      />

      {error && <AlertBanner variant="error" message={error} />}
      {successMsg && <AlertBanner variant="success" message={successMsg} />}

      {activeHandover && (
        <section className="card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Handshake className="h-5 w-5 text-[#6D28D9]" />
              <div>
                <h2 className="text-base font-bold text-[#141236]">
                  Match Handover &amp; Location Comparison
                </h2>
                <p className="text-xs text-slate-600">
                  Lost and found locations come strictly from each report and are never replaced
                  by a demonstration recovery point.
                </p>
                {activeHandover.owner_participant && activeHandover.finder_participant && (
                  <p className="mt-1 text-xs text-slate-700">
                    Match #{activeHandover.match_id} &bull; Item Owner:{" "}
                    <strong>{activeHandover.owner_participant.display_name}</strong> &bull; Finder:{" "}
                    <strong>{activeHandover.finder_participant.display_name}</strong>
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                to={`/matches/${activeHandover.match_id}/chat`}
                className="btn-secondary text-xs"
              >
                <MessageSquare className="h-3.5 w-3.5 text-[#6D28D9]" />
                <span>Private Match Chat</span>
                {(chatUnreadByMatch[activeHandover.match_id] || 0) > 0 && (
                  <span className="rounded-full bg-[#6D28D9] px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {chatUnreadByMatch[activeHandover.match_id]}
                  </span>
                )}
              </Link>
              {handovers.length > 1 && (
                <select
                  aria-label="Select match for handover"
                  value={activeHandover.match_id}
                  onChange={(e) => handleMatchSwitch(Number(e.target.value))}
                  className="input-field max-w-xs text-xs"
                >
                  {handovers.map((h) => (
                    <option key={h.match_id} value={h.match_id}>
                      Match #{h.match_id}: {h.lost_item_name}
                      {h.owner_participant?.display_name
                        ? ` (Owner: ${h.owner_participant.display_name})`
                        : ""}{" "}
                      vs {h.found_item_name}
                      {h.finder_participant?.display_name
                        ? ` (Finder: ${h.finder_participant.display_name})`
                        : ""}{" "}
                      [{h.match_status}]
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {/* 1. Actual Lost Item Location */}
            <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-4 text-xs space-y-1.5">
              <p className="font-bold text-[#6D28D9]">Lost Item Location</p>
              <p className="text-sm font-semibold text-[#141236]">
                {activeHandover.lost_location.location_name || "Location not provided"}
              </p>
              {activeHandover.lost_location.location_category && (
                <p className="text-slate-600">
                  Category: {activeHandover.lost_location.location_category}
                </p>
              )}
              <p className="text-slate-500">
                {activeHandover.lost_location.approximate_latitude !== null &&
                activeHandover.lost_location.approximate_latitude !== undefined &&
                activeHandover.lost_location.approximate_longitude !== null &&
                activeHandover.lost_location.approximate_longitude !== undefined
                  ? `Coordinates: ${activeHandover.lost_location.approximate_latitude.toFixed(4)}, ${activeHandover.lost_location.approximate_longitude.toFixed(4)}`
                  : "Coordinates not provided"}
              </p>
            </div>

            {/* 2. Actual Found Item Location */}
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-xs space-y-1.5">
              <p className="font-bold text-[#0F766E]">Found Item Location</p>
              <p className="text-sm font-semibold text-[#141236]">
                {activeHandover.found_location.location_name || "Location not provided"}
              </p>
              {activeHandover.found_location.location_category && (
                <p className="text-slate-600">
                  Category: {activeHandover.found_location.location_category}
                </p>
              )}
              <p className="text-slate-500">
                {activeHandover.found_location.approximate_latitude !== null &&
                activeHandover.found_location.approximate_latitude !== undefined &&
                activeHandover.found_location.approximate_longitude !== null &&
                activeHandover.found_location.approximate_longitude !== undefined
                  ? `Approx. coordinates: ${activeHandover.found_location.approximate_latitude.toFixed(4)}, ${activeHandover.found_location.approximate_longitude.toFixed(4)}`
                  : "Coordinates not provided"}
              </p>
            </div>

            {/* 3. Selected Recovery / Handover Point */}
            <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="font-bold text-amber-800">Selected Recovery / Handover Point</p>
                {activeHandover.selected_recovery_point?.is_synthetic_demo && (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                    DEMO DATA
                  </span>
                )}
              </div>
              {activeHandover.selected_recovery_point ? (
                <>
                  <p className="text-sm font-semibold text-[#141236]">
                    {activeHandover.selected_recovery_point.name}
                  </p>
                  <p className="text-slate-700">
                    Address: {activeHandover.selected_recovery_point.location}
                  </p>
                  {activeHandover.selected_recovery_point.landmark && (
                    <p className="text-slate-700">
                      Landmark: {activeHandover.selected_recovery_point.landmark}
                    </p>
                  )}
                  <p className="text-slate-500">
                    Coordinates:{" "}
                    {activeHandover.selected_recovery_point.latitude.toFixed(4)},{" "}
                    {activeHandover.selected_recovery_point.longitude.toFixed(4)}
                  </p>
                  {activeHandover.google_maps_url && (
                    <a
                      href={activeHandover.google_maps_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#6D28D9] hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Open in Google Maps
                    </a>
                  )}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {activeHandover.mutually_agreed ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                        <CheckCircle2 className="h-3 w-3" />
                        Handover Location Confirmed
                      </span>
                    ) : (
                      <div className="w-full space-y-2">
                        <span className="inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                          {activeHandover.proposed_by_role === activeHandover.user_role
                            ? "Proposed by you — awaiting counterparty confirmation"
                            : `Proposed by ${
                                activeHandover.proposed_by_role === "owner"
                                  ? "Item Owner"
                                  : "Finder"
                              } — awaiting your confirmation`}
                        </span>
                        {activeHandover.proposed_by_role &&
                          activeHandover.proposed_by_role !== activeHandover.user_role && (
                            <button
                              type="button"
                              disabled={savingSelection}
                              onClick={() =>
                                void handleSelectHandoverPoint(
                                  activeHandover.selected_recovery_point!.id
                                )
                              }
                              className="btn-primary w-full justify-center text-xs"
                            >
                              <Handshake className="h-4 w-4" />
                              {savingSelection
                                ? "Confirming..."
                                : "Confirm Mutual Handover Point"}
                            </button>
                          )}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <p className="text-slate-500">
                  No handover point selected yet. Choose a safe meeting desk below.
                </p>
              )}
            </div>
          </div>

          <div className="space-y-4 rounded-xl border border-slate-200 bg-[#FAF9FE] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <label
                  htmlFor="handover-point-select"
                  className="block text-sm font-bold text-[#141236]"
                >
                  Choose Safe Handover Point for Match #{activeHandover.match_id}
                </label>
                <p className="text-xs text-slate-600">
                  {activeHandover.handover_completed
                    ? `Handover for Match #${activeHandover.match_id} is already completed.`
                    : activeHandover.match_status === "verified" ||
                      activeHandover.match_status === "manual_approved"
                    ? `Match #${activeHandover.match_id} is ownership-verified. Select an active Recovery Point with valid coordinates below to coordinate handover.`
                    : `Match #${activeHandover.match_id} (${activeHandover.match_status}) is eligible to propose and mutually agree on a handover point; final physical handover confirmation unlocks after ownership verification.`}
                </p>
              </div>
              <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 border border-slate-200">
                {eligiblePoints.length} Eligible Point
                {eligiblePoints.length === 1 ? "" : "s"}
              </span>
            </div>

            {eligiblePoints.length > 0 ? (
              <>
                <div className="grid gap-3 md:grid-cols-2">
                  {eligiblePoints.map((pt) => {
                    const isPicked = selectedPointId === String(pt.id);
                    const isCurrentlyProposed =
                      activeHandover.selected_recovery_point?.id === pt.id;
                    return (
                      <div
                        key={pt.id}
                        data-testid={`selectable-recovery-point-${pt.id}`}
                        className={`rounded-xl border bg-white p-3.5 space-y-2.5 transition ${
                          isPicked
                            ? "border-[#6D28D9] ring-2 ring-[#6D28D9]/25"
                            : "border-slate-200"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#141236]">{pt.name}</p>
                            <p className="text-xs text-slate-600">{pt.location}</p>
                            {pt.landmark && (
                              <p className="text-[11px] text-slate-500">
                                Landmark: {pt.landmark}
                              </p>
                            )}
                            <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                              {pt.latitude.toFixed(4)}, {pt.longitude.toFixed(4)}
                            </p>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            {isCurrentlyProposed && (
                              <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                CURRENT PROPOSAL
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelectedPointId(String(pt.id))}
                              className={
                                isPicked
                                  ? "btn-primary px-3 py-1 text-xs"
                                  : "btn-secondary px-3 py-1 text-xs"
                              }
                            >
                              {isPicked ? "Selected" : "Select Point"}
                            </button>
                          </div>
                        </div>

                        <LocationMap
                          mapTestId={`handover-point-preview-map-${pt.id}`}
                          enableLostToFoundRoute={false}
                          heightClass="h-32"
                          points={[
                            {
                              label: pt.name,
                              locationName: pt.location,
                              latitude: pt.latitude,
                              longitude: pt.longitude,
                              role: "recovery",
                              isApproximate: false,
                            },
                          ]}
                        />
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-end gap-3 pt-1">
                  <div className="flex-1 min-w-[220px]">
                    <select
                      id="handover-point-select"
                      aria-label={`Choose Safe Handover Point for Match #${activeHandover.match_id}`}
                      value={selectedPointId}
                      onChange={(e) => setSelectedPointId(e.target.value)}
                      className="input-field bg-white text-xs"
                    >
                      <option value="">
                        -- Choose a Recovery Point with valid coordinates --
                      </option>
                      {eligiblePoints.map((pt) => (
                        <option key={pt.id} value={pt.id}>
                          {pt.name} — {pt.location} ({pt.latitude.toFixed(4)},{" "}
                          {pt.longitude.toFixed(4)})
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    disabled={
                      savingSelection ||
                      !selectedPointId ||
                      activeHandover.handover_completed
                    }
                    onClick={() => handleSelectHandoverPoint()}
                    className="btn-primary text-xs"
                  >
                    <Handshake className="h-4 w-4" />
                    {savingSelection
                      ? "Saving..."
                      : activeHandover.selected_recovery_point &&
                        !activeHandover.mutually_agreed &&
                        activeHandover.proposed_by_role &&
                        activeHandover.proposed_by_role !== activeHandover.user_role
                      ? "Propose Different Handover Point"
                      : "Propose / Select Handover Point"}
                  </button>
                </div>
              </>
            ) : (
              <AlertBanner
                variant="warning"
                message={`No active Recovery Points with valid saved coordinates are currently available for Match #${activeHandover.match_id}. Invalid or default coordinates (such as 0, 0 or 0, 12) cannot be selected until an administrator saves valid coordinates.`}
              />
            )}

            {unavailablePoints.length > 0 && (
              <div className="space-y-2 border-t border-slate-200 pt-3">
                <p className="text-xs font-bold text-amber-900">
                  Unavailable Recovery Points ({unavailablePoints.length})
                </p>
                <div className="space-y-2">
                  {unavailablePoints.map((pt) => {
                    const reason =
                      pt.unavailable_reason ||
                      (!pt.is_active
                        ? "Marked inactive by an administrator."
                        : `Invalid saved coordinates (${pt.latitude.toFixed(
                            4
                          )}, ${pt.longitude.toFixed(
                            4
                          )}). Coordinates like (0, 0) or (0, 12) are excluded until an administrator updates them via Edit Location.`);
                    return (
                      <div
                        key={pt.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-xs"
                      >
                        <div className="space-y-0.5">
                          <p className="font-semibold text-[#141236]">
                            {pt.name}{" "}
                            <span className="font-normal text-slate-600">
                              — {pt.location}
                            </span>
                          </p>
                          <p className="text-[11px] text-amber-900">{reason}</p>
                        </div>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => startEditPoint(pt)}
                            className="btn-secondary shrink-0 px-3 py-1 text-xs"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            Edit Location
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {activeHandover.selected_recovery_point && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-[#FAF9FE] p-3.5">
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[220px]">
                  <label
                    htmlFor="handover-schedule-input"
                    className="mb-1 block text-xs font-semibold text-[#141236]"
                  >
                    Handover Date &amp; Time (Requires Mutual Confirmation)
                  </label>
                  <input
                    id="handover-schedule-input"
                    type="datetime-local"
                    value={scheduledInput}
                    onChange={(e) => setScheduledInput(e.target.value)}
                    className="input-field text-xs"
                  />
                </div>
                <button
                  type="button"
                  disabled={savingSchedule || !scheduledInput.trim()}
                  onClick={handleUpdateSchedule}
                  className="btn-secondary text-xs"
                >
                  <Calendar className="h-4 w-4" />
                  {savingSchedule
                    ? "Saving Schedule..."
                    : activeHandover.scheduled_handover_at &&
                      !activeHandover.schedule_confirmed &&
                      activeHandover.schedule_proposed_by_role &&
                      activeHandover.schedule_proposed_by_role !== activeHandover.user_role &&
                      scheduledInput === toLocalDateTimeInput(activeHandover.scheduled_handover_at)
                    ? "Confirm Proposed Handover Time"
                    : "Propose / Update Handover Time"}
                </button>
              </div>
              {activeHandover.scheduled_handover_at && !activeHandover.schedule_confirmed && (
                <p className="text-[11px] font-medium text-amber-800">
                  Proposed time ({new Date(activeHandover.scheduled_handover_at).toLocaleString()}) is
                  pending counterparty confirmation and is not yet confirmed.
                </p>
              )}
            </div>
          )}

          {activeHandover.selected_recovery_point && (
            <HandoverCoordinationCard
              userRole={activeHandover.user_role}
              confirming={confirmingHandover}
              onConfirmHandover={handleConfirmActiveHandover}
              data={{
                matchId: activeHandover.match_id,
                pointId: activeHandover.selected_recovery_point.id,
                pointName: activeHandover.selected_recovery_point.name,
                pointLocation: activeHandover.selected_recovery_point.location,
                pointLandmark: activeHandover.selected_recovery_point.landmark,
                pointLatitude: activeHandover.selected_recovery_point.latitude,
                pointLongitude: activeHandover.selected_recovery_point.longitude,
                googleMapsUrl: activeHandover.google_maps_url,
                isSyntheticDemo: activeHandover.selected_recovery_point.is_synthetic_demo,
                proposedByRole: activeHandover.proposed_by_role,
                mutuallyAgreed: activeHandover.mutually_agreed,
                handoverStatus: activeHandover.handover_status || "proposed",
                matchStatus: activeHandover.match_status,
                scheduledHandoverAt: activeHandover.scheduled_handover_at,
                scheduleConfirmed: activeHandover.schedule_confirmed,
                ownerParticipant: activeHandover.owner_participant,
                finderParticipant: activeHandover.finder_participant,
                ownerHandoverConfirmed: activeHandover.owner_handover_confirmed,
                finderHandoverConfirmed: activeHandover.finder_handover_confirmed,
                handoverCompleted: activeHandover.handover_completed,
              }}
            />
          )}
        </section>
      )}

      {isAdmin && (
        <form onSubmit={handleSavePoint} className="card space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#141236]">
              {editingPointId !== null
                ? `Edit Recovery Point #${editingPointId} (Admin)`
                : "Add Configurable Recovery Point (Admin)"}
            </h2>
            {editingPointId !== null && (
              <button
                type="button"
                onClick={resetAdminForm}
                className="text-xs font-semibold text-slate-600 hover:underline"
              >
                Cancel Edit
              </button>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              required
              aria-label="Recovery point name"
              placeholder="Name (e.g., Vignan Campus Security Gate)"
              className="input-field"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <LocationAutocompleteInput
              required
              ariaLabel="Recovery point location"
              placeholder="Search place, university, bus stand, landmark, or city..."
              value={location}
              onChange={setLocation}
              onSelectSuggestion={handleAutocompleteSelect}
            />
            <input
              type="number"
              step="any"
              required
              aria-label="Recovery point latitude"
              placeholder="Latitude (-90 to 90, e.g., 16.2334)"
              className="input-field"
              value={latitude}
              onChange={(e) => setLatitude(e.target.value)}
            />
            <input
              type="number"
              step="any"
              required
              aria-label="Recovery point longitude"
              placeholder="Longitude (-180 to 180, e.g., 80.5509)"
              className="input-field"
              value={longitude}
              onChange={(e) => setLongitude(e.target.value)}
            />
          </div>
          <RecoveryPointLocationPickerMap
            latitude={latitude}
            longitude={longitude}
            externalSelectionNotice={selectionNotice}
            onCoordinatesChange={(latVal, lonVal) => {
              setLatitude(latVal);
              setLongitude(lonVal);
            }}
          />
          <input
            type="text"
            aria-label="Recovery point landmark"
            placeholder="Landmark (optional, e.g., Beside Main Gate Security Cabin)"
            className="input-field"
            value={landmark}
            onChange={(e) => setLandmark(e.target.value)}
          />
          <input
            type="text"
            aria-label="Recovery point description"
            placeholder="Description (optional)"
            className="input-field"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={isSyntheticDemo}
              onChange={(e) => setIsSyntheticDemo(e.target.checked)}
            />
            Mark as synthetic DEMO DATA location
          </label>
          <button type="submit" disabled={savingPoint} className="btn-primary text-xs">
            <Plus className="h-4 w-4" />
            {savingPoint
              ? "Saving..."
              : editingPointId !== null
              ? "Save Recovery Point Changes"
              : "Add Recovery Point"}
          </button>
        </form>
      )}

      {loading ? (
        <LoadingSkeleton lines={4} />
      ) : points.length === 0 ? (
        <EmptyState
          icon={QrCode}
          title="No active recovery points configured"
          description="An administrator can register configurable recovery points with validated coordinates."
        />
      ) : (
        <div className="space-y-6">
          <section className="card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-bold text-[#141236]">
                <MapPin className="h-5 w-5 text-[#F59E0B]" />
                {activeHandover
                  ? `Match #${activeHandover.match_id} Locations & Handover Map (OpenStreetMap)`
                  : "Recovery Points Map (OpenStreetMap)"}
              </h2>
              {anySyntheticOnMap && (
                <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                  RECOVERY POINTS: DEMO DATA
                </span>
              )}
            </div>
            <LocationMap points={mapPoints} heightClass="h-72 sm:h-80" />
          </section>

          <section className="card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[#141236]">
                  Configurable QR Destination Base URL (VITE_PUBLIC_APP_URL)
                </h2>
                <p className="text-xs text-slate-600">
                  {import.meta.env.PROD
                    ? "Production QR codes require your deployed https:// frontend domain via VITE_PUBLIC_APP_URL and never allow localhost or LAN IP addresses. Scanning opens handover details only and never auto-verifies ownership."
                    : "Local development defaults to VITE_PUBLIC_APP_URL or localhost, and supports a local Wi-Fi IP (e.g., http://192.168.1.25:5173) for phone testing. Production strictly enforces https:// public domains."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQrBaseUrl(defaultOrigin)}
                className="btn-secondary px-3 py-1.5 text-xs"
              >
                Reset to Configured Origin
              </button>
            </div>
            <input
              type="url"
              aria-label="QR destination base URL"
              className="input-field"
              value={qrBaseUrl}
              onChange={(e) => setQrBaseUrl(e.target.value)}
              placeholder={
                import.meta.env.PROD
                  ? "https://your-deployed-frontend.example.com"
                  : "http://localhost:5173 or http://192.168.x.x:5173"
              }
            />
            {resolvedDefault.error && (
              <AlertBanner variant="warning" message={resolvedDefault.error} />
            )}
          </section>

          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {points.map((pt) => {
              const payload = `findit://recovery-points/${pt.id}`;
              const destResult = resolvePointDestination(pt);
              const destinationUrl = destResult.url;
              const isSelectedForActive =
                activeHandover?.selected_recovery_point?.id === pt.id;
              return (
                <article
                  key={pt.id}
                  className={`card flex flex-col justify-between gap-4 ${
                    isSelectedForActive ? "ring-2 ring-[#F59E0B]" : ""
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-base font-bold text-[#141236]">{pt.name}</h2>
                        <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-600">
                          <MapPin className="h-3.5 w-3.5 text-[#6D28D9]" />
                          {pt.location}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <StatusBadge value={pt.is_active ? "active" : "closed"} />
                        {pt.is_synthetic_demo && (
                          <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            DEMO DATA
                          </span>
                        )}
                        {isSelectedForActive && (
                          <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            SELECTED HANDOVER
                          </span>
                        )}
                      </div>
                    </div>

                    {pt.description && <p className="text-xs text-slate-600">{pt.description}</p>}
                    <p className="text-[11px] text-slate-500">
                      Coordinates: {pt.latitude.toFixed(4)}, {pt.longitude.toFixed(4)}
                    </p>

                    {pt.qr_code_path && destinationUrl ? (
                      <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-[#FAF9FE] p-4 text-center">
                        <QRCodeSVG
                          id={`qr-svg-${pt.id}`}
                          value={destinationUrl}
                          size={112}
                        />
                        <p className="mt-2 font-mono text-[11px] text-slate-700 break-all">
                          {destinationUrl}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] text-slate-400">{payload}</p>
                      </div>
                    ) : pt.qr_code_path && destResult.error ? (
                      <AlertBanner variant="warning" message={destResult.error} />
                    ) : null}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Link
                      to={`/recovery-points/${pt.id}`}
                      className="btn-primary flex-1 text-xs"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open Destination Page
                    </Link>
                    {pt.qr_code_path && (
                      <button
                        type="button"
                        onClick={() => handleDownloadQr(pt.id)}
                        className="btn-secondary flex-1 text-xs"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download QR
                      </button>
                    )}
                    {activeHandover &&
                      !isSelectedForActive &&
                      (pt.is_active &&
                      pt.has_valid_coordinates !== false &&
                      isValidCoordinatePoint(pt.latitude, pt.longitude) ? (
                        <button
                          type="button"
                          disabled={savingSelection}
                          onClick={() => handleSelectHandoverPoint(pt.id)}
                          className="btn-secondary w-full text-xs"
                        >
                          <Handshake className="h-3.5 w-3.5" />
                          Use for Match #{activeHandover.match_id}
                        </button>
                      ) : (
                        <p className="w-full rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-900">
                          {pt.unavailable_reason ||
                            "Unavailable for Match Handover: invalid saved coordinates."}
                        </p>
                      ))}
                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => startEditPoint(pt)}
                          className="btn-secondary flex-1 text-xs"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit Location
                        </button>
                        <button
                          type="button"
                          onClick={() => handleGenerateQr(pt.id)}
                          className="btn-secondary flex-1 text-xs"
                        >
                          <QrCode className="h-4 w-4" />
                          {pt.qr_code_path ? "Regenerate QR" : "Generate QR"}
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
