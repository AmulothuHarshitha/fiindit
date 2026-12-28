import React, { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { ArrowLeft, Calendar, Lock, MapPin, MessageSquare, ShieldCheck } from "lucide-react";
import { matchService } from "../services/matchService";
import { itemService } from "../services/itemService";
import { chatService } from "../services/chatService";
import { recoveryPointService } from "../services/recoveryPointService";
import { useOptionalAuth } from "../context/AuthContext";
import { useRealtimeSync } from "../hooks/useRealtimeSync";
import { useResolvedRecoveryPoint } from "../hooks/useResolvedRecoveryPoints";
import type { Item, MatchHandoverContext, MatchItemSummary } from "../types";
import { AlertBanner } from "../components/common/AlertBanner";
import { AuthImage } from "../components/common/AuthImage";
import { EmptyState } from "../components/common/EmptyState";
import { LoadingSkeleton } from "../components/common/LoadingSkeleton";
import {
  LocationMap,
  type MapMarkerPoint,
  type MapRouteRequest,
} from "../components/common/LocationMap";
import { isValidCoordinatePoint } from "../utils/routing";
import { ScoreBar } from "../components/common/ScoreBar";
import { StatusBadge } from "../components/common/StatusBadge";
import { HandoverCoordinationCard } from "../components/matches/HandoverCoordinationCard";
import { parseApiError } from "../utils/error";
import { formatDateTime, formatScorePercent, formatTierLabel } from "../utils/format";

export const MatchDetailsPage: React.FC = () => {
  const { matchId } = useParams();
  const numericMatchId = Number(matchId);
  const location = useLocation();
  const state = (location.state || {}) as {
    match?: MatchItemSummary;
    lostItem?: Item | null;
  };

  const stateMatch =
    state.match && state.match.match_id === numericMatchId ? state.match : null;
  const stateLostItem =
    stateMatch && state.lostItem && state.lostItem.id === stateMatch.lost_item_id
      ? state.lostItem
      : null;

  const auth = useOptionalAuth();
  const user = auth?.user ?? null;
  const [match, setMatch] = useState<MatchItemSummary | null>(stateMatch);
  const [lostItem, setLostItem] = useState<Item | null>(stateLostItem);
  const [foundItem, setFoundItem] = useState<Item | null>(null);
  const [handoverCtx, setHandoverCtx] = useState<MatchHandoverContext | null>(null);
  const [chatUnread, setChatUnread] = useState<number>(0);
  const [confirmingProposedPoint, setConfirmingProposedPoint] = useState(false);
  const [respondingProposal, setRespondingProposal] = useState(false);
  const [confirmingHandover, setConfirmingHandover] = useState(false);
  const [handoverMsg, setHandoverMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(!stateMatch);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!numericMatchId) {
      setMatch(null);
      setLostItem(null);
      setLoading(false);
      return;
    }

    const validStateMatch =
      state.match && state.match.match_id === numericMatchId ? state.match : null;
    const validStateLost =
      validStateMatch && state.lostItem && state.lostItem.id === validStateMatch.lost_item_id
        ? state.lostItem
        : null;

    let active = true;
    setError(null);
    setMatch(validStateMatch);
    setLostItem(validStateLost);
    setLoading(!validStateMatch);

    const load = async () => {
      try {
        const fetchedMatch = await matchService.getMatchDetail(numericMatchId);
        if (!active) return;
        setMatch(fetchedMatch);
        if (fetchedMatch.viewer_role === "finder") {
          const ownedFound = await Promise.resolve(
            itemService.getItem(fetchedMatch.found_item_id)
          ).catch(() => null);
          if (active) {
            setFoundItem(
              ownedFound && ownedFound.id === fetchedMatch.found_item_id ? ownedFound : null
            );
          }
        } else {
          const item = await Promise.resolve(
            itemService.getItem(fetchedMatch.lost_item_id)
          ).catch(() => null);
          if (active) {
            setLostItem(item && item.id === fetchedMatch.lost_item_id ? item : null);
          }
        }
        const hCtx =
          typeof recoveryPointService.getMatchHandover === "function"
            ? await Promise.resolve(
                recoveryPointService.getMatchHandover(fetchedMatch.match_id)
              ).catch(() => null)
            : null;
        if (active && hCtx) setHandoverCtx(hCtx);
      } catch (err) {
        if (active && !validStateMatch) setError(parseApiError(err).message);
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [numericMatchId, state.match, state.lostItem]);

  const silentRefreshMatch = useCallback(async () => {
    if (!numericMatchId) return;
    try {
      const [latestMatch, latestHandover] = await Promise.all([
        typeof matchService.getMatchDetail === "function"
          ? Promise.resolve(matchService.getMatchDetail(numericMatchId)).catch(() => null)
          : Promise.resolve(null),
        typeof recoveryPointService.getMatchHandover === "function"
          ? Promise.resolve(recoveryPointService.getMatchHandover(numericMatchId)).catch(
              () => null
            )
          : Promise.resolve(null),
      ]);
      if (latestMatch) {
        setMatch(latestMatch);
        if (latestMatch.viewer_role === "finder") {
          const latestFound = await Promise.resolve(
            itemService.getItem(latestMatch.found_item_id)
          ).catch(() => null);
          if (latestFound && latestFound.id === latestMatch.found_item_id) {
            setFoundItem(latestFound);
          }
        } else {
          const latestLost = await Promise.resolve(
            itemService.getItem(latestMatch.lost_item_id)
          ).catch(() => null);
          if (latestLost && latestLost.id === latestMatch.lost_item_id) {
            setLostItem(latestLost);
          }
        }
      }
      if (latestHandover) setHandoverCtx(latestHandover);
    } catch {
      // Preserve UI state cleanly on transient network failures
    }
  }, [numericMatchId]);

  const loadChatUnread = useCallback(async () => {
    if (!numericMatchId || typeof chatService?.getUnreadCount !== "function") return;
    try {
      const res = await Promise.resolve(chatService.getUnreadCount()).catch(() => null);
      if (res && res.by_match) {
        setChatUnread(res.by_match[numericMatchId] || 0);
      }
    } catch {
      // Safe fallback
    }
  }, [numericMatchId]);

  useEffect(() => {
    void loadChatUnread();
  }, [loadChatUnread]);

  useRealtimeSync({
    enabled: Boolean(numericMatchId),
    matchId: numericMatchId,
    onHandoverUpdate: silentRefreshMatch,
    onChatUpdate: loadChatUnread,
  });

  const selectedRpForResolve = handoverCtx?.selected_recovery_point
    ? {
        id: handoverCtx.selected_recovery_point.id,
        name: handoverCtx.selected_recovery_point.name,
        location: handoverCtx.selected_recovery_point.location,
        latitude: handoverCtx.selected_recovery_point.latitude,
        longitude: handoverCtx.selected_recovery_point.longitude,
      }
    : match?.handover?.selected_recovery_point_id
    ? {
        id: match.handover.selected_recovery_point_id,
        name: match.handover.recovery_point_name,
        location: match.handover.recovery_point_location,
        latitude: match.handover.recovery_point_latitude,
        longitude: match.handover.recovery_point_longitude,
      }
    : null;

  const { resolution: rpResolution } =
    useResolvedRecoveryPoint(selectedRpForResolve);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <LoadingSkeleton lines={5} />
      </div>
    );
  }

  if (!match) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Link to="/search" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#6D28D9]">
          <ArrowLeft className="h-4 w-4" />
          Back to AI Discovery
        </Link>
        {error ? (
          <AlertBanner variant="error" message={error} />
        ) : (
          <EmptyState
            icon={ShieldCheck}
            title={`Match #${matchId} not found`}
            description="Run AI matching from Discovery to inspect match evidence and locations."
            action={
              <Link to="/search" className="btn-primary">
                Go to AI Discovery
              </Link>
            }
          />
        )}
      </div>
    );
  }

  const locCtx = match.location_context;
  const resolvedRole: "owner" | "finder" | "admin" =
    match.viewer_role ||
    (handoverCtx?.user_role === "finder"
      ? "finder"
      : handoverCtx?.user_role === "owner"
      ? "owner"
      : handoverCtx?.user_role === "admin"
      ? "admin"
      : foundItem && user?.id === foundItem.owner_id
      ? "finder"
      : "owner");
  const isFinderView = resolvedRole === "finder";

  const mapPoints: MapMarkerPoint[] = [];
  let lostPoint: MapMarkerPoint | null = null;
  let foundPoint: MapMarkerPoint | null = null;
  let recoveryPoint: MapMarkerPoint | null = null;

  const lostLat = locCtx?.lost_location?.approximate_latitude;
  const lostLon = locCtx?.lost_location?.approximate_longitude;
  if (isValidCoordinatePoint(lostLat, lostLon)) {
    lostPoint = {
      label: isFinderView ? "Approximate Lost Location" : "Lost Item Location",
      locationName: locCtx?.lost_location?.location_name,
      latitude: lostLat!,
      longitude: lostLon!,
      role: "lost",
      isApproximate: Boolean(locCtx?.lost_location?.is_approximate),
    };
  } else if (
    !isFinderView &&
    isValidCoordinatePoint(lostItem?.latitude, lostItem?.longitude)
  ) {
    lostPoint = {
      label: "Lost Item Location",
      locationName: lostItem?.location,
      latitude: lostItem!.latitude!,
      longitude: lostItem!.longitude!,
      role: "lost",
      isApproximate: false,
    };
  }
  if (lostPoint) mapPoints.push(lostPoint);

  const foundLat = locCtx?.found_location?.approximate_latitude;
  const foundLon = locCtx?.found_location?.approximate_longitude;
  if (isValidCoordinatePoint(foundLat, foundLon)) {
    foundPoint = {
      label: isFinderView ? "Found Item Location" : "Approximate Found Location",
      locationName: locCtx?.found_location?.location_name,
      latitude: foundLat!,
      longitude: foundLon!,
      role: "found",
      isApproximate: Boolean(locCtx?.found_location?.is_approximate),
    };
  } else if (
    isFinderView &&
    isValidCoordinatePoint(foundItem?.latitude, foundItem?.longitude)
  ) {
    foundPoint = {
      label: "Found Item Location",
      locationName: foundItem?.location,
      latitude: foundItem!.latitude!,
      longitude: foundItem!.longitude!,
      role: "found",
      isApproximate: false,
    };
  }
  if (foundPoint) mapPoints.push(foundPoint);

  const hasLostCoord = Boolean(lostPoint);
  const hasFoundCoord = Boolean(foundPoint);

  const selectedRp = handoverCtx?.selected_recovery_point;
  const customProp =
    handoverCtx?.custom_handover_proposal ??
    match.handover?.custom_handover_proposal ??
    null;
  const rpId =
    selectedRp?.id ?? match.handover?.selected_recovery_point_id ?? null;
  const rpLat = selectedRp?.latitude ?? match.handover?.recovery_point_latitude;
  const rpLon = selectedRp?.longitude ?? match.handover?.recovery_point_longitude;
  const rpName = selectedRp?.name || match.handover?.recovery_point_name;
  const rpLocation =
    selectedRp?.location || match.handover?.recovery_point_location;

  // Only plot the match's explicitly selected Recovery/Handover Point or participant-proposed location when saved or valid geocoded coordinates exist.
  const hasSavedRpCoords = Boolean(rpId && isValidCoordinatePoint(rpLat, rpLon));
  const resolvedRpLat = hasSavedRpCoords
    ? rpLat!
    : rpResolution?.status === "geocoded"
    ? rpResolution.latitude
    : null;
  const resolvedRpLon = hasSavedRpCoords
    ? rpLon!
    : rpResolution?.status === "geocoded"
    ? rpResolution.longitude
    : null;

  if (rpId && resolvedRpLat !== null && resolvedRpLon !== null) {
    recoveryPoint = {
      label: `Selected Handover Point: ${rpName || "Recovery Point"}`,
      locationName: rpLocation,
      latitude: resolvedRpLat,
      longitude: resolvedRpLon,
      role: "recovery",
      isApproximate: !hasSavedRpCoords,
    };
    mapPoints.push(recoveryPoint);
  } else if (
    customProp &&
    customProp.status !== "rejected" &&
    isValidCoordinatePoint(customProp.latitude, customProp.longitude)
  ) {
    recoveryPoint = {
      label: `Participant-Proposed Handover Point: ${customProp.place_name}`,
      locationName: customProp.address,
      latitude: customProp.latitude,
      longitude: customProp.longitude,
      role: "recovery",
      isApproximate: false,
    };
    mapPoints.push(recoveryPoint);
  }

  const effectiveMatchStatus = (
    handoverCtx?.match_status ||
    match.status ||
    ""
  ).toLowerCase();
  const isVerifiedMatch =
    effectiveMatchStatus === "verified" ||
    effectiveMatchStatus === "manual_approved";

  const mapRoutes: MapRouteRequest[] = [];
  if (isVerifiedMatch && recoveryPoint) {
    const handoverOrigin = isFinderView
      ? foundPoint || lostPoint
      : lostPoint || foundPoint;
    if (handoverOrigin) {
      mapRoutes.push({
        id: "handover_route",
        label:
          handoverOrigin.role === "found"
            ? "Handover Route (Found → Recovery Point)"
            : "Handover Route (Lost → Recovery Point)",
        from: handoverOrigin,
        to: recoveryPoint,
        color: "#D97706",
      });
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/search" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#6D28D9]">
          <ArrowLeft className="h-4 w-4" />
          Back to AI Discovery
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={`/matches/${match.match_id}/chat`}
            className="btn-secondary"
          >
            <MessageSquare className="h-4 w-4 text-[#6D28D9]" />
            <span>Open Private Chat</span>
            {chatUnread > 0 && (
              <span className="rounded-full bg-[#6D28D9] px-1.5 py-0.5 text-[10px] font-bold text-white">
                {chatUnread}
              </span>
            )}
          </Link>
          {isFinderView ? (
            <>
              <Link
                to={`/verification/${match.match_id}`}
                state={{ match }}
                className="btn-secondary"
              >
                <ShieldCheck className="h-4 w-4" />
                Verification Status
              </Link>
              <Link
                to={`/recovery-points?matchId=${match.match_id}`}
                className="btn-primary"
              >
                <MapPin className="h-4 w-4" />
                Coordinate Handover
              </Link>
            </>
          ) : (
            <Link
              to={`/verification/${match.match_id}`}
              state={{ match, lostItem }}
              className="btn-primary"
            >
              <ShieldCheck className="h-4 w-4" />
              Verify Ownership
            </Link>
          )}
        </div>
      </div>

      <div className="card space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#6D28D9]">
              Potential Match – Verification Required
            </p>
            <h1 className="mt-1 text-2xl font-bold text-[#141236]">
              Match #{match.match_id}: Lost #{match.lost_item_id} vs Found #{match.found_item_id}
            </h1>
            {(handoverCtx?.owner_participant || match.handover?.owner_participant) && (
              <p className="mt-1 text-xs text-slate-600">
                Item Owner:{" "}
                <strong>
                  {(handoverCtx?.owner_participant || match.handover?.owner_participant)?.display_name}
                </strong>{" "}
                &bull; Finder:{" "}
                <strong>
                  {(handoverCtx?.finder_participant || match.handover?.finder_participant)?.display_name}
                </strong>
              </p>
            )}
          </div>
          <div className="text-right">
            <p className="text-3xl font-extrabold text-[#141236]">
              {formatScorePercent(match.overall_score)}
            </p>
            <div className="mt-1 flex justify-end gap-2">
              <StatusBadge
                value={match.candidate_tier}
                label={formatTierLabel(match.candidate_tier)}
              />
              <StatusBadge value={match.status} />
            </div>
          </div>
        </div>

        <AlertBanner
          variant="info"
          message="Visual and semantic similarity help surface candidates, but AI does not guarantee two reports refer to the exact same physical object. Complete private ownership verification before arranging handover."
        />
      </div>

      {/* Location Comparison & OpenStreetMap */}
      <div className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold text-[#141236]">
            <MapPin className="h-5 w-5 text-[#6D28D9]" />
            Location &amp; Time Context (Approximate Area)
          </h2>
          {locCtx?.location_relation && (
            <StatusBadge
              value="suggested"
              label={formatTierLabel(locCtx.location_relation)}
            />
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-[#FAF9FE] p-4 text-xs space-y-1.5">
            <p className="font-bold text-[#6D28D9]">
              {isFinderView ? "Approximate Lost Location" : "Lost Item Location"}
            </p>
            <p className="text-sm font-semibold text-[#141236]">
              {locCtx?.lost_location?.location_name || lostItem?.location || "Location not provided"}
            </p>
            {(locCtx?.lost_location?.location_category || lostItem?.location_category) && (
              <p className="text-slate-600">
                Category:{" "}
                <strong>
                  {locCtx?.lost_location?.location_category || lostItem?.location_category}
                </strong>
              </p>
            )}
            {!isFinderView &&
              (locCtx?.lost_location?.location_description || lostItem?.location_description) && (
                <p className="text-slate-600">
                  Notes:{" "}
                  {locCtx?.lost_location?.location_description || lostItem?.location_description}
                </p>
              )}
            <p className="flex items-center gap-1 text-slate-500">
              <Calendar className="h-3.5 w-3.5" />
              {formatDateTime(locCtx?.lost_location?.event_time || lostItem?.event_time)}
            </p>
            {isFinderView && (
              <p className="text-[11px] text-slate-500">
                Privacy note: exact owner notes and personal addresses are never exposed.
              </p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-[#FAF9FE] p-4 text-xs space-y-1.5">
            <p className="font-bold text-[#10B981]">
              {isFinderView ? "Found Item Location" : "Approximate Found Location"}
            </p>
            <p className="text-sm font-semibold text-[#141236]">
              {locCtx?.found_location?.location_name || foundItem?.location || "Location not provided"}
            </p>
            {(locCtx?.found_location?.location_category || foundItem?.location_category) && (
              <p className="text-slate-600">
                Category:{" "}
                <strong>
                  {locCtx?.found_location?.location_category || foundItem?.location_category}
                </strong>
              </p>
            )}
            {isFinderView &&
              (locCtx?.found_location?.location_description || foundItem?.location_description) && (
                <p className="text-slate-600">
                  Notes:{" "}
                  {locCtx?.found_location?.location_description || foundItem?.location_description}
                </p>
              )}
            <p className="flex items-center gap-1 text-slate-500">
              <Calendar className="h-3.5 w-3.5" />
              {formatDateTime(locCtx?.found_location?.event_time || foundItem?.event_time)}
            </p>
            {!isFinderView && (
              <p className="text-[11px] text-slate-500">
                Privacy note: exact finder notes and personal addresses are never exposed.
              </p>
            )}
          </div>
        </div>

        <LocationMap
          points={mapPoints}
          distanceKm={locCtx?.distance_km}
          routes={mapRoutes}
        />

        {!hasLostCoord && !hasFoundCoord && (
          <p className="text-xs text-slate-500">
            Location coordinates were not provided on either report. Missing locations are never
            fabricated and are excluded from penalty in scoring. You can still view demonstration
            handover desks on the Recovery Map.
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-700">
          <div>
            <strong className="text-[#141236]">Selected Recovery / Handover Point:</strong>{" "}
            {handoverCtx?.selected_recovery_point ? (
              <span>
                {handoverCtx.selected_recovery_point.name} (
                {handoverCtx.selected_recovery_point.location})
                {handoverCtx.selected_recovery_point.landmark
                  ? ` — Landmark: ${handoverCtx.selected_recovery_point.landmark}`
                  : ""}
                {handoverCtx.mutually_agreed
                  ? " — Handover Location Confirmed"
                  : " — Awaiting Counterparty Confirmation"}
              </span>
            ) : match.handover?.selected_recovery_point_id ? (
              <span>
                {match.handover.recovery_point_name} ({match.handover.recovery_point_location})
                {match.handover.recovery_point_landmark
                  ? ` — Landmark: ${match.handover.recovery_point_landmark}`
                  : ""}
                {match.handover.mutually_agreed
                  ? " — Handover Location Confirmed"
                  : " — Awaiting Counterparty Confirmation"}
              </span>
            ) : customProp ? (
              <span>
                {customProp.place_name} ({customProp.address})
                {customProp.landmark ? ` — Landmark: ${customProp.landmark}` : ""}
                {" — "}
                {customProp.status === "accepted"
                  ? "Participant-Proposed Handover Confirmed"
                  : customProp.status === "rejected"
                  ? "Proposal Declined (Suggest Another)"
                  : "Participant Proposal Awaiting Counterparty Confirmation"}
              </span>
            ) : (
              <span className="text-slate-500">Not selected yet</span>
            )}
          </div>
          <Link
            to={`/recovery-points?matchId=${match.match_id}`}
            className="font-semibold text-[#6D28D9] hover:underline"
          >
            {(handoverCtx?.selected_recovery_point || customProp) &&
            !handoverCtx?.mutually_agreed
              ? "Review, Confirm, or Suggest Handover Point"
              : "Select or Suggest Handover Point"}{" "}
            &rarr;
          </Link>
        </div>

        {handoverMsg && <AlertBanner variant="success" message={handoverMsg} />}

        {(handoverCtx || match.handover) && (
          <HandoverCoordinationCard
            userRole={
              handoverCtx?.user_role ||
              (resolvedRole === "finder" ? "finder" : "owner")
            }
            confirmingProposedPoint={confirmingProposedPoint}
            onConfirmProposedPoint={async (pointId) => {
              if (confirmingProposedPoint) return;
              setConfirmingProposedPoint(true);
              setHandoverMsg(null);
              setError(null);
              try {
                const updated = await recoveryPointService.selectHandoverPoint(
                  match.match_id,
                  pointId
                );
                setHandoverCtx(updated);
                setHandoverMsg(
                  updated.mutually_agreed
                    ? "Handover Location Confirmed! Both participants have been notified."
                    : "Handover point proposal updated. Waiting for counterparty confirmation."
                );
              } catch (err) {
                setError(parseApiError(err).message);
              } finally {
                setConfirmingProposedPoint(false);
              }
            }}
            respondingProposal={respondingProposal}
            onRespondProposal={async (decision, reason) => {
              if (respondingProposal) return;
              setRespondingProposal(true);
              setHandoverMsg(null);
              setError(null);
              try {
                const updated = await recoveryPointService.respondLocationProposal(
                  match.match_id,
                  decision,
                  reason
                );
                setHandoverCtx(updated);
                setHandoverMsg(
                  decision === "accept"
                    ? "Handover Location Confirmed! Both participants have been notified."
                    : "Proposed handover location declined. Either participant can suggest an alternative location."
                );
              } catch (err) {
                setError(parseApiError(err).message);
              } finally {
                setRespondingProposal(false);
              }
            }}
            confirming={confirmingHandover}
            onConfirmHandover={async () => {
              if (confirmingHandover) return;
              setConfirmingHandover(true);
              setHandoverMsg(null);
              setError(null);
              try {
                const updated = await recoveryPointService.confirmHandover(match.match_id);
                setHandoverCtx(updated);
                setHandoverMsg(
                  updated.handover_completed
                    ? "Handover completed! Both Finder and Item Owner have confirmed recovery."
                    : "Your handover confirmation has been recorded."
                );
              } catch (err) {
                setError(parseApiError(err).message);
              } finally {
                setConfirmingHandover(false);
              }
            }}
            data={{
              matchId: match.match_id,
              pointId:
                handoverCtx?.selected_recovery_point?.id ??
                match.handover?.selected_recovery_point_id,
              pointName:
                handoverCtx?.selected_recovery_point?.name ||
                match.handover?.recovery_point_name ||
                customProp?.place_name,
              pointLocation:
                handoverCtx?.selected_recovery_point?.location ||
                match.handover?.recovery_point_location ||
                customProp?.address,
              pointLandmark:
                handoverCtx?.selected_recovery_point?.landmark ||
                match.handover?.recovery_point_landmark ||
                customProp?.landmark,
              pointLatitude:
                handoverCtx?.selected_recovery_point?.latitude ??
                match.handover?.recovery_point_latitude ??
                customProp?.latitude,
              pointLongitude:
                handoverCtx?.selected_recovery_point?.longitude ??
                match.handover?.recovery_point_longitude ??
                customProp?.longitude,
              googleMapsUrl:
                handoverCtx?.google_maps_url ||
                match.handover?.google_maps_url ||
                customProp?.google_maps_url,
              isSyntheticDemo:
                handoverCtx?.selected_recovery_point?.is_synthetic_demo ??
                match.handover?.is_synthetic_demo ??
                false,
              handoverLocationSource:
                handoverCtx?.handover_location_source ??
                match.handover?.handover_location_source,
              customHandoverProposal: customProp,
              proposedByRole:
                handoverCtx?.proposed_by_role ?? match.handover?.proposed_by_role,
              mutuallyAgreed:
                handoverCtx?.mutually_agreed ?? match.handover?.mutually_agreed ?? false,
              handoverStatus:
                handoverCtx?.handover_status ||
                match.handover?.handover_status ||
                "not_selected",
              matchStatus: handoverCtx?.match_status || match.status,
              scheduledHandoverAt:
                handoverCtx?.scheduled_handover_at ??
                match.handover?.scheduled_handover_at,
              scheduleConfirmed:
                handoverCtx?.schedule_confirmed ?? match.handover?.schedule_confirmed,
              ownerParticipant:
                handoverCtx?.owner_participant || match.handover?.owner_participant,
              finderParticipant:
                handoverCtx?.finder_participant || match.handover?.finder_participant,
              ownerHandoverConfirmed:
                handoverCtx?.owner_handover_confirmed ??
                match.handover?.owner_handover_confirmed,
              finderHandoverConfirmed:
                handoverCtx?.finder_handover_confirmed ??
                match.handover?.finder_handover_confirmed,
              handoverCompleted:
                handoverCtx?.handover_completed ?? match.handover?.handover_completed,
            }}
          />
        )}

        {locCtx?.evaluation_note && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-700">
            <span>
              <strong className="text-[#141236]">Location &amp; Time Assessment:</strong>{" "}
              {locCtx.evaluation_note}
            </span>
            <Link
              to={`/recovery-points?matchId=${match.match_id}`}
              className="font-semibold text-[#6D28D9] hover:underline"
            >
              Open Recovery Map &rarr;
            </Link>
          </div>
        )}
      </div>

      {/* Visual Comparison */}
      <div className="grid gap-6 md:grid-cols-2">
        <div className="card space-y-3">
          {isFinderView ? (
            <>
              <h2 className="text-base font-bold text-[#141236]">
                Lost Report #{match.lost_item_id} Evidence
              </h2>
              {match.lost_item_preview && (
                <div className="rounded-lg border border-slate-200 bg-[#FAF9FE] p-3 text-xs space-y-1">
                  <p className="text-sm font-semibold text-[#141236]">
                    {match.lost_item_preview.item_name}
                  </p>
                  <p className="text-slate-700">{match.lost_item_preview.description}</p>
                  <p className="text-slate-500">
                    {match.lost_item_preview.category
                      ? `Category: ${match.lost_item_preview.category}`
                      : ""}
                    {match.lost_item_preview.color
                      ? `${match.lost_item_preview.category ? " • " : ""}Color: ${match.lost_item_preview.color}`
                      : ""}
                  </p>
                </div>
              )}
              <div className="flex h-44 flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-[#FAF9FE] p-5 text-center">
                <Lock className="h-6 w-6 text-slate-400" />
                <p className="mt-2 text-sm font-semibold text-slate-700">
                  Owner Photo &amp; Private Answers Protected by Backend Privacy Rules
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Finders cannot view the owner&apos;s uploaded photograph or private verification
                  details.
                </p>
              </div>
            </>
          ) : (
            <>
              <h2 className="text-base font-bold text-[#141236]">Your Lost Item Photograph</h2>
              {(() => {
                const verifiedLost =
                  lostItem && lostItem.id === match.lost_item_id
                    ? lostItem
                    : match.lost_item_preview &&
                      match.lost_item_preview.id === match.lost_item_id
                    ? match.lost_item_preview
                    : null;
                if (!verifiedLost) {
                  return <p className="text-xs text-slate-500">Lost item ID #{match.lost_item_id}</p>;
                }
                return (
                  <>
                    <AuthImage
                      key={`lost-item-${verifiedLost.id}-${verifiedLost.image_url || ""}`}
                      itemId={verifiedLost.id}
                      hasImage={verifiedLost.has_image}
                      imageUrl={verifiedLost.image_url}
                      alt={verifiedLost.item_name}
                      className="h-56 w-full rounded-lg object-cover"
                    />
                    <p className="text-sm font-semibold text-[#141236]">
                      {verifiedLost.item_name}{" "}
                      <span className="text-xs font-normal text-slate-500">
                        (Report #{verifiedLost.id}
                        {verifiedLost.category ? ` • Category: ${verifiedLost.category}` : ""}
                        {verifiedLost.color ? ` • Color: ${verifiedLost.color}` : ""})
                      </span>
                    </p>
                    <p className="text-xs text-slate-600">{verifiedLost.description}</p>
                  </>
                );
              })()}
            </>
          )}
        </div>

        <div className="card flex flex-col justify-between space-y-3">
          {isFinderView ? (
            <div className="space-y-3">
              <h2 className="text-base font-bold text-[#141236]">Your Found Item Photograph</h2>
              {(() => {
                const verifiedFound =
                  foundItem && foundItem.id === match.found_item_id
                    ? foundItem
                    : match.found_item_preview &&
                      match.found_item_preview.id === match.found_item_id
                    ? match.found_item_preview
                    : null;
                if (!verifiedFound) {
                  return (
                    <p className="text-xs text-slate-500">Found item ID #{match.found_item_id}</p>
                  );
                }
                return (
                  <>
                    <AuthImage
                      key={`found-item-${verifiedFound.id}-${verifiedFound.image_url || ""}`}
                      itemId={verifiedFound.id}
                      hasImage={verifiedFound.has_image}
                      imageUrl={verifiedFound.image_url}
                      alt={verifiedFound.item_name}
                      className="h-56 w-full rounded-lg object-cover"
                    />
                    <p className="text-sm font-semibold text-[#141236]">
                      {verifiedFound.item_name}{" "}
                      <span className="text-xs font-normal text-slate-500">
                        (Report #{verifiedFound.id}
                        {verifiedFound.category ? ` • Category: ${verifiedFound.category}` : ""}
                        {verifiedFound.color ? ` • Color: ${verifiedFound.color}` : ""})
                      </span>
                    </p>
                    <p className="text-xs text-slate-600">{verifiedFound.description}</p>
                  </>
                );
              })()}
            </div>
          ) : (
            <div className="space-y-3">
              <h2 className="text-base font-bold text-[#141236]">
                Found Report #{match.found_item_id} Evidence
              </h2>
              {match.found_item_preview && (
                <div className="rounded-lg border border-slate-200 bg-[#FAF9FE] p-3 text-xs space-y-1">
                  <p className="text-sm font-semibold text-[#141236]">
                    {match.found_item_preview.item_name}
                  </p>
                  <p className="text-slate-700">{match.found_item_preview.description}</p>
                  <p className="text-slate-500">
                    {match.found_item_preview.category
                      ? `Category: ${match.found_item_preview.category}`
                      : ""}
                    {match.found_item_preview.color
                      ? `${match.found_item_preview.category ? " • " : ""}Color: ${match.found_item_preview.color}`
                      : ""}
                  </p>
                </div>
              )}
              <div className="flex h-44 flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-[#FAF9FE] p-5 text-center">
                <Lock className="h-6 w-6 text-slate-400" />
                <p className="mt-2 text-sm font-semibold text-slate-700">
                  Finder Photo &amp; Contact Protected by Backend Privacy Rules
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Phase 2 restricts direct access to another user&apos;s uploaded image until
                  ownership verification and recovery coordination. The visual score below was
                  computed server-side by CLIP.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Signal Breakdown & Conflicts */}
      <div className="card space-y-4">
        <h2 className="text-base font-bold text-[#141236]">
          Multi-Agent Evidence Breakdown (Coverage: {formatScorePercent(match.evidence_coverage)})
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <ScoreBar label="Visual Similarity (CLIP)" score={match.signals.image} />
          <ScoreBar label="Semantic Description (MiniLM)" score={match.signals.semantic} />
          <ScoreBar label="Object Attribute Discrimination" score={match.signals.attributes} />
          <ScoreBar label="Route & Checkpoint Compatibility" score={match.signals.journey} />
          <ScoreBar label="Location & Time Compatibility" score={match.signals.location_time} />
        </div>

        {match.conflicting_attributes.length > 0 && (
          <AlertBanner
            variant="warning"
            title="Conflicting Characteristics"
            message={match.conflicting_attributes.join("\n")}
          />
        )}

        {match.missing_signals.length > 0 && (
          <p className="text-xs text-slate-500">
            Unavailable signals (excluded from denominator, not counted as 0):{" "}
            {match.missing_signals.join(", ")}
          </p>
        )}

        <div className="rounded-xl border border-slate-200 bg-[#FAF9FE] p-4 text-sm text-slate-700">
          <p className="font-semibold text-[#141236]">Explainable AI Summary</p>
          <p className="mt-1 whitespace-pre-line">{match.explanation}</p>
        </div>
      </div>
    </div>
  );
};
