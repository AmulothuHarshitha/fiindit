import React from "react";
import { Link } from "react-router-dom";
import {
  Calendar,
  CheckCircle2,
  ExternalLink,
  Handshake,
  MapPin,
  MessageSquare,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import type { HandoverParticipantInfo } from "../../types";
import { StatusBadge } from "../common/StatusBadge";
import { formatDateTime } from "../../utils/format";

interface HandoverCardData {
  matchId: number;
  pointId?: number | null;
  pointName?: string | null;
  pointLocation?: string | null;
  pointLandmark?: string | null;
  pointLatitude?: number | null;
  pointLongitude?: number | null;
  googleMapsUrl?: string | null;
  isSyntheticDemo?: boolean;
  proposedByRole?: string | null;
  mutuallyAgreed: boolean;
  handoverStatus: string;
  matchStatus?: string;
  scheduledHandoverAt?: string | null;
  scheduleConfirmed?: boolean;
  ownerParticipant?: HandoverParticipantInfo | null;
  finderParticipant?: HandoverParticipantInfo | null;
  ownerHandoverConfirmed?: boolean;
  finderHandoverConfirmed?: boolean;
  handoverCompleted?: boolean;
}

interface HandoverCoordinationCardProps {
  data: HandoverCardData;
  userRole: "owner" | "finder" | "admin" | string;
  confirming?: boolean;
  onConfirmHandover?: () => void;
  confirmingProposedPoint?: boolean;
  onConfirmProposedPoint?: (pointId: number) => void;
}

const STATUS_LABELS: Record<string, string> = {
  not_selected: "Handover Point Not Selected",
  proposed: "Proposed (Awaiting Mutual Agreement)",
  ready_for_handover: "Ready for Handover",
  partially_confirmed: "Partially Confirmed",
  completed: "Handover Completed",
};

export const HandoverCoordinationCard: React.FC<HandoverCoordinationCardProps> = ({
  data,
  userRole,
  confirming = false,
  onConfirmHandover,
  confirmingProposedPoint = false,
  onConfirmProposedPoint,
}) => {
  const canConfirmProposedPoint =
    Boolean(data.pointName) &&
    Boolean(data.pointId) &&
    !data.mutuallyAgreed &&
    Boolean(data.proposedByRole) &&
    data.proposedByRole !== userRole &&
    (userRole === "finder" || userRole === "owner") &&
    Boolean(onConfirmProposedPoint);

  const verificationSatisfied =
    !data.matchStatus ||
    data.matchStatus === "verified" ||
    data.matchStatus === "manual_approved";

  const canConfirmFinder =
    verificationSatisfied &&
    data.mutuallyAgreed &&
    userRole === "finder" &&
    !data.finderHandoverConfirmed &&
    !data.handoverCompleted;
  const canConfirmOwner =
    verificationSatisfied &&
    data.mutuallyAgreed &&
    userRole === "owner" &&
    !data.ownerHandoverConfirmed &&
    !data.handoverCompleted;

  const badgeVariant =
    data.handoverStatus === "completed"
      ? "verified"
      : data.handoverStatus === "ready_for_handover"
      ? "matched"
      : data.handoverStatus === "partially_confirmed"
      ? "pending"
      : "not_started";

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <Handshake className="h-4 w-4 text-[#6D28D9]" />
          <h3 className="text-sm font-bold text-[#141236]">
            Handover Coordination &amp; Participant Roles (Match #{data.matchId})
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={`/matches/${data.matchId}/chat`}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-[#FAF9FE] px-2.5 py-1 text-xs font-semibold text-[#141236] hover:bg-violet-50"
          >
            <MessageSquare className="h-3.5 w-3.5 text-[#6D28D9]" />
            Open Chat
          </Link>
          <StatusBadge
            value={badgeVariant}
            label={STATUS_LABELS[data.handoverStatus] || data.handoverStatus}
          />
        </div>
      </div>

      {/* Selected / Mutually Agreed Handover Location */}
      <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-xs space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 font-bold text-amber-900">
            <MapPin className="h-3.5 w-3.5" />
            Handover Location
          </p>
          <div className="flex items-center gap-1.5">
            {data.isSyntheticDemo && data.pointName && (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                DEMO DATA
              </span>
            )}
            {data.mutuallyAgreed && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                <CheckCircle2 className="h-3 w-3" />
                Handover Location Confirmed
              </span>
            )}
          </div>
        </div>
        {data.pointName ? (
          <>
            <p className="text-sm font-semibold text-[#141236]">{data.pointName}</p>
            <p className="text-slate-700">Address: {data.pointLocation}</p>
            {data.pointLandmark && (
              <p className="text-slate-700">Landmark: {data.pointLandmark}</p>
            )}
            {data.pointLatitude !== null &&
            data.pointLatitude !== undefined &&
            data.pointLongitude !== null &&
            data.pointLongitude !== undefined ? (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <p className="text-slate-500">
                  Coordinates: {data.pointLatitude.toFixed(4)}, {data.pointLongitude.toFixed(4)}
                </p>
                {data.googleMapsUrl && (
                  <a
                    href={data.googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-violet-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#6D28D9] hover:bg-violet-50"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Open in Google Maps
                  </a>
                )}
              </div>
            ) : (
              <p className="text-slate-500">
                Google Maps navigation unavailable (coordinates not provided).
              </p>
            )}
            {data.scheduleConfirmed && data.scheduledHandoverAt ? (
              <p className="flex items-center gap-1 pt-1 font-semibold text-emerald-800">
                <Calendar className="h-3.5 w-3.5" />
                Confirmed Handover Schedule: {formatDateTime(data.scheduledHandoverAt)}
              </p>
            ) : data.scheduledHandoverAt ? (
              <p className="flex items-center gap-1 pt-1 text-amber-800">
                <Calendar className="h-3.5 w-3.5" />
                Proposed Time (Unconfirmed — Awaiting Agreement):{" "}
                {formatDateTime(data.scheduledHandoverAt)}
              </p>
            ) : null}
            {!data.mutuallyAgreed && data.proposedByRole && onConfirmProposedPoint && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 bg-white p-2.5">
                <p className="text-[11px] font-semibold text-amber-900">
                  {data.proposedByRole === userRole
                    ? "Proposed by you — awaiting counterparty confirmation."
                    : `Proposed by ${
                        data.proposedByRole === "owner" ? "Item Owner" : "Finder"
                      } — review this location and confirm to finalize handover.`}
                </p>
                {canConfirmProposedPoint && data.pointId && (
                  <button
                    type="button"
                    disabled={confirmingProposedPoint}
                    onClick={() => onConfirmProposedPoint(data.pointId!)}
                    className="btn-primary px-3 py-1.5 text-xs"
                  >
                    <Handshake className="h-3.5 w-3.5" />
                    {confirmingProposedPoint
                      ? "Confirming..."
                      : "Confirm Mutual Handover Point"}
                  </button>
                )}
              </div>
            )}
          </>
        ) : (
          <p className="text-slate-600">
            No recovery point selected yet. Both Item Owner and Finder must mutually agree on a
            handover point first.
          </p>
        )}
      </div>

      {/* Participants & Responsibilities */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-violet-200 bg-violet-50/60 p-3 text-xs space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 font-bold text-[#6D28D9]">
              <UserCheck className="h-3.5 w-3.5" />
              Item Owner (Lost Report)
            </span>
            {userRole === "owner" && (
              <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-800">
                YOU
              </span>
            )}
          </div>
          <p className="text-sm font-semibold text-[#141236]">
            {data.ownerParticipant?.display_name || "Item Owner"}
          </p>
          <p className="text-slate-700">
            <strong>Responsibility:</strong>{" "}
            {data.ownerParticipant?.responsibility ||
              "Receives the item at the agreed handover location"}
          </p>
          <p className="text-slate-600">
            Location Agreement:{" "}
            <strong className="text-[#141236]">
              {data.ownerParticipant?.point_agreed ? "Agreed" : "Pending"}
            </strong>{" "}
            &bull; Handover Status:{" "}
            <strong className="text-[#141236]">
              {data.ownerHandoverConfirmed
                ? `Confirmed Received (${formatDateTime(data.ownerParticipant?.handover_confirmed_at)})`
                : "Pending Explicit Receipt Confirmation"}
            </strong>
          </p>
        </div>

        <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-xs space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 font-bold text-[#0F766E]">
              <UserCheck className="h-3.5 w-3.5" />
              Finder (Found Report)
            </span>
            {userRole === "finder" && (
              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                YOU
              </span>
            )}
          </div>
          <p className="text-sm font-semibold text-[#141236]">
            {data.finderParticipant?.display_name || "Finder"}
          </p>
          <p className="text-slate-700">
            <strong>Responsibility:</strong>{" "}
            {data.finderParticipant?.responsibility ||
              "Brings the found item to the agreed handover location"}
          </p>
          <p className="text-slate-600">
            Location Agreement:{" "}
            <strong className="text-[#141236]">
              {data.finderParticipant?.point_agreed ? "Agreed" : "Pending"}
            </strong>{" "}
            &bull; Handover Status:{" "}
            <strong className="text-[#141236]">
              {data.finderHandoverConfirmed
                ? `Confirmed Drop-Off (${formatDateTime(data.finderParticipant?.handover_confirmed_at)})`
                : "Pending Explicit Drop-Off Confirmation"}
            </strong>
          </p>
        </div>
      </div>

      {/* Explicit Handover Confirmation Controls */}
      {data.handoverCompleted ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
          <p className="font-bold">Handover Completed &amp; Explicitly Confirmed by Both Parties</p>
          <p className="mt-0.5">
            Both Finder and Item Owner confirmed physical handover at{" "}
            {data.pointName || "the agreed recovery point"}.
          </p>
        </div>
      ) : !verificationSatisfied && data.mutuallyAgreed ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <p>
            <strong>Ownership Verification Required:</strong> Complete private ownership
            verification (or administrator manual approval) before confirming physical handover.
          </p>
          {userRole === "owner" && (
            <Link to={`/verification/${data.matchId}`} className="btn-primary px-3 py-1.5 text-xs">
              Verify Ownership
            </Link>
          )}
        </div>
      ) : (
        onConfirmHandover &&
        (canConfirmFinder || canConfirmOwner) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-[#FAF9FE] p-3">
            <p className="text-xs text-slate-700">
              {canConfirmFinder
                ? "Have you brought the found item to the agreed handover location?"
                : "Have you received your lost item from the agreed handover location?"}
            </p>
            <button
              type="button"
              disabled={confirming}
              onClick={onConfirmHandover}
              className="btn-primary text-xs"
            >
              <ShieldCheck className="h-4 w-4" />
              {confirming
                ? "Confirming..."
                : canConfirmFinder
                ? "Confirm Item Brought to Handover Point"
                : "Confirm Item Received"}
            </button>
          </div>
        )
      )}

      <p className="text-[11px] text-slate-500">
        Security &amp; Privacy: Scanning a QR code displays public recovery desk info only, never
        exposes phone numbers or private verification answers, and never marks an item recovered
        automatically without explicit confirmation from both participants.
      </p>
    </div>
  );
};
