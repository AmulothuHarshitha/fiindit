import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Calendar,
  Camera,
  CheckCircle2,
  ExternalLink,
  Handshake,
  MapPin,
  MessageSquare,
  Plus,
  XCircle,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useRealtimeSync } from "../hooks/useRealtimeSync";
import { chatService } from "../services/chatService";
import { recoveryPointService } from "../services/recoveryPointService";
import type { MatchHandoverContext } from "../types";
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
import { HandoverCoordinationCard } from "../components/matches/HandoverCoordinationCard";
import { parseApiError } from "../utils/error";
import { isValidCoordinatePoint } from "../utils/routing";

function toLocalDateTimeInput(iso?: string | null): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(
    dt.getHours()
  )}:${pad(dt.getMinutes())}`;
}

function isValidCoordinatePair(latRaw: string, lonRaw: string): string | null {
  return validateRecoveryPointCoordinates(latRaw, lonRaw).error;
}

function proposalStatusBadge(status?: string | null) {
  if (status === "accepted") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
        <CheckCircle2 className="h-3 w-3" />
        Accepted
      </span>
    );
  }
  if (status === "rejected") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-800">
        <XCircle className="h-3 w-3" />
        Rejected
      </span>
    );
  }
  return (
    <span className="inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
      Pending
    </span>
  );
}

export const RecoveryPointsPage: React.FC = () => {
  useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedMatchId = Number(searchParams.get("matchId") || "0");
  const [scannerOpen, setScannerOpen] = useState(false);

  const [handovers, setHandovers] = useState<MatchHandoverContext[]>([]);
  const [activeMatchId, setActiveMatchId] = useState<number>(requestedMatchId || 0);
  const [respondingProposal, setRespondingProposal] = useState(false);
  const [showDeclineReason, setShowDeclineReason] = useState(false);
  const [declineReason, setDeclineReason] = useState("");
  const [confirmingHandover, setConfirmingHandover] = useState(false);
  const [scheduledInput, setScheduledInput] = useState("");
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [chatUnreadByMatch, setChatUnreadByMatch] = useState<Record<number, number>>({});

  // Participant-proposed handover location form (match-scoped, private to Owner & Finder)
  const [showSuggestForm, setShowSuggestForm] = useState(false);
  const [customPlaceName, setCustomPlaceName] = useState("");
  const [customAddress, setCustomAddress] = useState("");
  const [customLandmark, setCustomLandmark] = useState("");
  const [customLat, setCustomLat] = useState("");
  const [customLon, setCustomLon] = useState("");
  const [customSelectionNotice, setCustomSelectionNotice] = useState<{
    text: string;
    key: number;
  } | null>(null);
  const [submittingCustom, setSubmittingCustom] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadHandovers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const ctxs = await recoveryPointService
        .listHandoverContexts()
        .catch(() => [] as MatchHandoverContext[]);
      setHandovers(ctxs);
      if (ctxs.length > 0) {
        const isApprovedMatch = (c: MatchHandoverContext) =>
          c.match_status === "verified" || c.match_status === "manual_approved";
        const awaitingPendingResponse = ctxs.find(
          (c) =>
            c.custom_handover_proposal?.status === "pending" &&
            !c.mutually_agreed &&
            c.proposed_by_role &&
            c.proposed_by_role !== c.user_role
        );
        const chosen =
          ctxs.find((c) => c.match_id === requestedMatchId) ||
          ctxs.find((c) => c.match_id === activeMatchId) ||
          awaitingPendingResponse ||
          ctxs.find((c) => Boolean(c.custom_handover_proposal)) ||
          ctxs.find((c) => isApprovedMatch(c)) ||
          ctxs[0];
        setActiveMatchId(chosen.match_id);
        setScheduledInput(toLocalDateTimeInput(chosen.scheduled_handover_at));
      }
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [requestedMatchId]);

  useEffect(() => {
    void loadHandovers();
  }, [loadHandovers]);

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
              c.custom_handover_proposal?.status === "pending" &&
              !c.mutually_agreed &&
              c.proposed_by_role &&
              c.proposed_by_role !== c.user_role
          ) ||
          ctxs[0];
        setActiveMatchId(chosen.match_id);
        setScheduledInput(toLocalDateTimeInput(chosen.scheduled_handover_at));
      }
    } catch {
      // Preserve current state on network failure
    }
  }, [activeMatchId, requestedMatchId]);

  const refreshChatUnread = useCallback(async () => {
    if (typeof chatService?.getUnreadCount !== "function") return;
    try {
      const res = await Promise.resolve(chatService.getUnreadCount()).catch(() => null);
      if (res?.by_match) setChatUnreadByMatch(res.by_match);
    } catch {
      // Ignore transient error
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
  const activeProposal = activeHandover?.custom_handover_proposal ?? null;

  const handleMatchSwitch = (newMatchId: number) => {
    setActiveMatchId(newMatchId);
    const ctx = handovers.find((h) => h.match_id === newMatchId);
    setScheduledInput(toLocalDateTimeInput(ctx?.scheduled_handover_at));
    setShowSuggestForm(false);
    setShowDeclineReason(false);
    setDeclineReason("");
  };

  const resetCustomProposalForm = () => {
    setCustomPlaceName("");
    setCustomAddress("");
    setCustomLandmark("");
    setCustomLat("");
    setCustomLon("");
    setCustomSelectionNotice(null);
    setShowSuggestForm(false);
  };

  const handleCustomAutocompleteSelect = (suggestion: LocationSuggestion) => {
    const latStr = suggestion.latitude.toFixed(6);
    const lonStr = suggestion.longitude.toFixed(6);
    setCustomAddress(suggestion.fullLabel);
    setCustomPlaceName((prev) => (prev.trim() ? prev : suggestion.placeName));
    setCustomLat(latStr);
    setCustomLon(lonStr);
    setError(null);
    setCustomSelectionNotice((prev) => ({
      text: `Selected '${suggestion.placeName}' (${latStr}, ${lonStr}). Map preview and coordinates updated.`,
      key: (prev?.key ?? 0) + 1,
    }));
  };

  const handleProposeCustomLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeHandover || submittingCustom) return;
    if (customPlaceName.trim().length < 2) {
      setError("Please enter a short place name (at least 2 characters).");
      return;
    }
    if (customAddress.trim().length < 2) {
      setError("Please search and select or enter an address (at least 2 characters).");
      return;
    }
    const coordErr = isValidCoordinatePair(customLat, customLon);
    if (coordErr) {
      setError(coordErr);
      return;
    }

    setSubmittingCustom(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const updated = await recoveryPointService.proposeLocation(
        activeHandover.match_id,
        {
          place_name: customPlaceName.trim(),
          address: customAddress.trim(),
          landmark: customLandmark.trim() || undefined,
          latitude: Number(customLat),
          longitude: Number(customLon),
        }
      );
      setHandovers((prev) =>
        prev.map((h) => (h.match_id === updated.match_id ? updated : h))
      );
      resetCustomProposalForm();
      setSuccessMsg(
        `Proposed participant handover location '${updated.custom_handover_proposal?.place_name}' for Match #${updated.match_id}. Waiting for counterparty acceptance.`
      );
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setSubmittingCustom(false);
    }
  };

  const handleRespondCustomProposal = async (
    decision: "accept" | "reject",
    reasonArg?: string
  ) => {
    if (!activeHandover || respondingProposal) return;
    setRespondingProposal(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const finalReason = reasonArg !== undefined ? reasonArg : declineReason;
      const updated = await recoveryPointService.respondLocationProposal(
        activeHandover.match_id,
        decision,
        decision === "reject" ? finalReason : undefined
      );
      setHandovers((prev) =>
        prev.map((h) => (h.match_id === updated.match_id ? updated : h))
      );
      setShowDeclineReason(false);
      setDeclineReason("");
      setSuccessMsg(
        decision === "accept"
          ? `Handover Location Confirmed for Match #${updated.match_id} at '${updated.custom_handover_proposal?.place_name}'. Both participants have been notified.`
          : `Declined proposed handover location for Match #${updated.match_id}. Either participant can suggest an alternative location.`
      );
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setRespondingProposal(false);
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

  // Plot ONLY Lost Location, Found Location, and THIS match's participant-proposed location (never Admin Recovery Points)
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

    if (
      activeProposal &&
      activeProposal.status !== "rejected" &&
      isValidCoordinatePoint(activeProposal.latitude, activeProposal.longitude)
    ) {
      mapPoints.push({
        label: `Participant-Proposed Location: ${activeProposal.place_name}`,
        locationName: activeProposal.address,
        latitude: activeProposal.latitude,
        longitude: activeProposal.longitude,
        role: "recovery",
        isApproximate: false,
      });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#141236]">
            Participant Handover &amp; Location Coordination
          </h1>
          <p className="text-sm text-slate-600">
            Compare actual lost and found locations, suggest a safe meeting place for your match,
            mutually agree before handover, and coordinate via private chat.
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

      {loading ? (
        <LoadingSkeleton lines={4} />
      ) : !activeHandover ? (
        <EmptyState
          icon={MapPin}
          title="No active match handovers yet"
          description="Once a Lost & Found match is created for your report, you and the other participant can propose and mutually confirm a meeting location here."
          action={
            <Link to="/search" className="btn-primary text-xs">
              Open AI Discovery
            </Link>
          }
        />
      ) : (
        <div className="space-y-6">
          <section className="card space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Handshake className="h-5 w-5 text-[#6D28D9]" />
                <div>
                  <h2 className="text-base font-bold text-[#141236]">
                    Match Handover &amp; Location Comparison
                  </h2>
                  <p className="text-xs text-slate-600">
                    Handover locations are proposed and agreed upon privately by the Item Owner and
                    Finder for each individual match.
                  </p>
                  {activeHandover.owner_participant && activeHandover.finder_participant && (
                    <p className="mt-1 text-xs text-slate-700">
                      Match #{activeHandover.match_id} &bull; Item Owner:{" "}
                      <strong>{activeHandover.owner_participant.display_name}</strong> &bull;{" "}
                      Finder: <strong>{activeHandover.finder_participant.display_name}</strong>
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
              {/* 1. Lost Item Location */}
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
                    ? `Coordinates: ${activeHandover.lost_location.approximate_latitude.toFixed(
                        4
                      )}, ${activeHandover.lost_location.approximate_longitude.toFixed(4)}`
                    : "Coordinates not provided"}
                </p>
              </div>

              {/* 2. Found Item Location */}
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
                    ? `Approx. coordinates: ${activeHandover.found_location.approximate_latitude.toFixed(
                        4
                      )}, ${activeHandover.found_location.approximate_longitude.toFixed(4)}`
                    : "Coordinates not provided"}
                </p>
              </div>

              {/* 3. Participant-Proposed Handover Location for this Match */}
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-indigo-900">Proposed Handover Location</p>
                  <div className="flex items-center gap-1.5">
                    {activeProposal ? (
                      <>
                        <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
                          Participant-Proposed
                        </span>
                        {proposalStatusBadge(activeProposal.status)}
                      </>
                    ) : (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                        Not Proposed
                      </span>
                    )}
                  </div>
                </div>

                {activeProposal ? (
                  (() => {
                    const isRejected = activeProposal.status === "rejected";
                    const canRespond =
                      activeProposal.status === "pending" &&
                      !activeHandover.mutually_agreed &&
                      Boolean(activeProposal.proposed_by_role) &&
                      activeProposal.proposed_by_role !== activeHandover.user_role;

                    return (
                      <>
                        <p className="text-sm font-semibold text-[#141236]">
                          {activeProposal.place_name}
                        </p>
                        <p className="text-slate-700">Address: {activeProposal.address}</p>
                        {activeProposal.landmark && (
                          <p className="text-slate-700">Landmark: {activeProposal.landmark}</p>
                        )}
                        <p className="text-slate-500">
                          Coordinates: {activeProposal.latitude.toFixed(4)},{" "}
                          {activeProposal.longitude.toFixed(4)}
                        </p>
                        {activeProposal.google_maps_url && (
                          <a
                            href={activeProposal.google_maps_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#6D28D9] hover:underline"
                          >
                            <ExternalLink className="h-3 w-3" />
                            Open in Google Maps
                          </a>
                        )}
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {activeHandover.mutually_agreed && !isRejected ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                              <CheckCircle2 className="h-3 w-3" />
                              Handover Location Confirmed
                            </span>
                          ) : isRejected ? (
                            <div className="w-full space-y-1 rounded border border-rose-200 bg-rose-50 p-2 text-[11px] text-rose-800">
                              <p className="font-semibold">
                                Proposal Declined by{" "}
                                {activeProposal.rejected_by_role === "owner"
                                  ? "Item Owner"
                                  : "Finder"}
                              </p>
                              {activeProposal.rejection_reason && (
                                <p>Reason: {activeProposal.rejection_reason}</p>
                              )}
                              <button
                                type="button"
                                onClick={() => setShowSuggestForm(true)}
                                className="font-semibold text-[#6D28D9] hover:underline"
                              >
                                Suggest Alternative Location &rarr;
                              </button>
                            </div>
                          ) : (
                            <div className="w-full space-y-2">
                              <span className="inline-block rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-900">
                                {activeProposal.proposed_by_role === activeHandover.user_role
                                  ? "Proposed by you — awaiting counterparty confirmation"
                                  : `Proposed by ${
                                      activeProposal.proposed_by_role === "owner"
                                        ? "Item Owner"
                                        : "Finder"
                                    } — awaiting your acceptance`}
                              </span>
                              {canRespond && (
                                <div className="space-y-2">
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      disabled={respondingProposal}
                                      onClick={() => void handleRespondCustomProposal("accept")}
                                      className="btn-primary flex-1 justify-center text-xs"
                                    >
                                      <Handshake className="h-4 w-4" />
                                      {respondingProposal
                                        ? "Saving..."
                                        : "Accept Proposed Location"}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={respondingProposal}
                                      onClick={() => setShowDeclineReason((prev) => !prev)}
                                      className="btn-secondary px-3 py-1.5 text-xs text-rose-700 border-rose-200 hover:bg-rose-50"
                                    >
                                      <XCircle className="h-3.5 w-3.5" />
                                      Decline
                                    </button>
                                  </div>
                                  {showDeclineReason && (
                                    <div className="space-y-1.5">
                                      <input
                                        type="text"
                                        aria-label="Decline proposal reason"
                                        placeholder="Optional reason (e.g. Too far, suggest main gate)"
                                        value={declineReason}
                                        onChange={(e) => setDeclineReason(e.target.value)}
                                        className="input-field bg-white text-xs"
                                      />
                                      <button
                                        type="button"
                                        disabled={respondingProposal}
                                        onClick={() =>
                                          void handleRespondCustomProposal("reject", declineReason)
                                        }
                                        className="w-full rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                                      >
                                        Confirm Decline
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </>
                    );
                  })()
                ) : (
                  <p className="text-slate-500">
                    No participant-proposed location yet for Match #{activeHandover.match_id}.
                    Click &ldquo;Suggest New Handover Location&rdquo; below to propose one.
                  </p>
                )}
              </div>
            </div>

            {/* Primary Participant Handover Location Proposal Panel */}
            <div className="space-y-4 rounded-xl border border-slate-200 bg-[#FAF9FE] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#141236]">
                    Coordinate Handover Location for Match #{activeHandover.match_id}
                  </h3>
                  <p className="text-xs text-slate-600">
                    {activeHandover.handover_completed
                      ? `Handover for Match #${activeHandover.match_id} is completed.`
                      : activeHandover.match_status === "verified" ||
                        activeHandover.match_status === "manual_approved"
                      ? "Suggest a public meeting place for this match. The other participant must accept it before mutual agreement is finalized."
                      : `Match #${activeHandover.match_id} (${activeHandover.match_status}) can coordinate and mutually agree on a meeting location now; physical handover confirmation unlocks after ownership verification.`}
                  </p>
                </div>
                {!activeHandover.handover_completed && (
                  <button
                    type="button"
                    onClick={() => setShowSuggestForm((prev) => !prev)}
                    className={showSuggestForm ? "btn-secondary text-xs" : "btn-primary text-xs"}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {showSuggestForm
                      ? "Hide Custom Location Form"
                      : "Suggest New Handover Location"}
                  </button>
                )}
              </div>

              {showSuggestForm && !activeHandover.handover_completed && (
                <form
                  onSubmit={handleProposeCustomLocation}
                  data-testid="participant-handover-proposal-form"
                  className="rounded-xl border border-indigo-200 bg-white p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-[#141236]">
                        Suggest New Handover Location (Participant-Proposed &bull; Match #
                        {activeHandover.match_id} Only)
                      </h4>
                      <p className="text-[11px] text-slate-600">
                        Private to you and your Match #{activeHandover.match_id} counterparty.
                        Requires explicit acceptance from the other participant before confirmation.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={resetCustomProposalForm}
                      className="text-xs font-semibold text-slate-500 hover:underline"
                    >
                      Cancel
                    </button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <input
                      type="text"
                      required
                      aria-label="Suggested handover place name"
                      placeholder="Place Name (e.g., Tenali Railway Station Entrance)"
                      className="input-field text-xs"
                      value={customPlaceName}
                      onChange={(e) => setCustomPlaceName(e.target.value)}
                    />
                    <LocationAutocompleteInput
                      required
                      ariaLabel="Suggested handover address search"
                      placeholder="Search place, college gate, bus stand, or address..."
                      value={customAddress}
                      onChange={setCustomAddress}
                      onSelectSuggestion={handleCustomAutocompleteSelect}
                    />
                    <input
                      type="number"
                      step="any"
                      required
                      aria-label="Suggested handover latitude"
                      placeholder="Latitude (-90 to 90, e.g., 16.2428)"
                      className="input-field text-xs"
                      value={customLat}
                      onChange={(e) => setCustomLat(e.target.value)}
                    />
                    <input
                      type="number"
                      step="any"
                      required
                      aria-label="Suggested handover longitude"
                      placeholder="Longitude (-180 to 180, e.g., 80.6400)"
                      className="input-field text-xs"
                      value={customLon}
                      onChange={(e) => setCustomLon(e.target.value)}
                    />
                  </div>

                  <RecoveryPointLocationPickerMap
                    latitude={customLat}
                    longitude={customLon}
                    externalSelectionNotice={customSelectionNotice}
                    onCoordinatesChange={(latVal, lonVal) => {
                      setCustomLat(latVal);
                      setCustomLon(lonVal);
                    }}
                  />

                  {!isValidCoordinatePair(customLat, customLon) && (
                    <div
                      data-testid="participant-proposal-preview"
                      className="rounded-lg border border-indigo-100 bg-indigo-50/60 p-3 text-xs space-y-1"
                    >
                      <p className="font-bold text-indigo-900">
                        Preview: {customPlaceName.trim() || "Suggested Handover Location"}
                      </p>
                      <p className="text-slate-700">
                        Address: {customAddress.trim() || "Selected coordinates"}
                      </p>
                      <p className="font-mono text-[11px] text-slate-600">
                        Coordinates: {Number(customLat).toFixed(4)}, {Number(customLon).toFixed(4)}
                      </p>
                    </div>
                  )}

                  <input
                    type="text"
                    aria-label="Suggested handover landmark"
                    placeholder="Optional landmark (e.g., Beside Main Ticket Counter)"
                    className="input-field text-xs"
                    value={customLandmark}
                    onChange={(e) => setCustomLandmark(e.target.value)}
                  />

                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={resetCustomProposalForm}
                      className="btn-secondary text-xs"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submittingCustom}
                      className="btn-primary text-xs"
                    >
                      <Handshake className="h-4 w-4" />
                      {submittingCustom
                        ? "Submitting Proposal..."
                        : "Propose Handover Location"}
                    </button>
                  </div>
                </form>
              )}
            </div>

            {activeProposal && (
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
                    Proposed time (
                    {new Date(activeHandover.scheduled_handover_at).toLocaleString()}) is pending
                    counterparty confirmation and is not yet confirmed.
                  </p>
                )}
              </div>
            )}

            <HandoverCoordinationCard
              userRole={activeHandover.user_role}
              confirming={confirmingHandover}
              onConfirmHandover={handleConfirmActiveHandover}
              respondingProposal={respondingProposal}
              onRespondProposal={handleRespondCustomProposal}
              data={{
                matchId: activeHandover.match_id,
                pointId: null,
                pointName: activeProposal?.place_name,
                pointLocation: activeProposal?.address,
                pointLandmark: activeProposal?.landmark,
                pointLatitude: activeProposal?.latitude,
                pointLongitude: activeProposal?.longitude,
                googleMapsUrl: activeProposal?.google_maps_url || activeHandover.google_maps_url,
                isSyntheticDemo: false,
                handoverLocationSource: activeProposal ? "participant_proposed" : null,
                customHandoverProposal: activeProposal,
                proposedByRole: activeProposal?.proposed_by_role || activeHandover.proposed_by_role,
                mutuallyAgreed:
                  Boolean(activeProposal && activeProposal.status === "accepted") &&
                  activeHandover.mutually_agreed,
                handoverStatus: activeProposal
                  ? activeHandover.handover_status || "proposed"
                  : "not_selected",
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
          </section>

          <section className="card space-y-3">
            <h2 className="flex items-center gap-2 text-base font-bold text-[#141236]">
              <MapPin className="h-5 w-5 text-[#F59E0B]" />
              Match #{activeHandover.match_id} Locations &amp; Handover Map (OpenStreetMap)
            </h2>
            <LocationMap points={mapPoints} heightClass="h-72 sm:h-80" />
          </section>
        </div>
      )}
    </div>
  );
};
