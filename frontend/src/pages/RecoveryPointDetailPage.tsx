import React, { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Download, Lock, MapPin, QrCode, ShieldAlert } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useOptionalAuth } from "../context/AuthContext";
import { recoveryPointService } from "../services/recoveryPointService";
import type { MatchHandoverContext, RecoveryPoint } from "../types";
import { AlertBanner } from "../components/common/AlertBanner";
import { LoadingSkeleton } from "../components/common/LoadingSkeleton";
import { LocationMap } from "../components/common/LocationMap";
import { StatusBadge } from "../components/common/StatusBadge";
import { HandoverCoordinationCard } from "../components/matches/HandoverCoordinationCard";
import { parseApiError } from "../utils/error";
import {
  buildRecoveryPointDestinationUrl,
  resolvePublicAppOrigin,
} from "../utils/qr";

export const RecoveryPointDetailPage: React.FC = () => {
  const { pointId } = useParams();
  const numericId = Number(pointId);
  const auth = useOptionalAuth();
  const isAuthenticated = auth?.isAuthenticated ?? false;

  const [point, setPoint] = useState<RecoveryPoint | null>(null);
  const [handovers, setHandovers] = useState<MatchHandoverContext[]>([]);
  const [confirmingMatchId, setConfirmingMatchId] = useState<number | null>(null);
  const [handoverNotice, setHandoverNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
          <p className="text-xs text-slate-500">
            Coordinates: {point.latitude.toFixed(4)}, {point.longitude.toFixed(4)}
          </p>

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
                  pointLatitude: h.selected_recovery_point?.latitude ?? point.latitude,
                  pointLongitude: h.selected_recovery_point?.longitude ?? point.longitude,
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
        <h2 className="text-base font-bold text-[#141236]">
          Recovery Point Location (OpenStreetMap)
        </h2>
        <LocationMap
          points={[
            {
              label: point.name,
              locationName: point.location,
              latitude: point.latitude,
              longitude: point.longitude,
              role: "recovery",
              isApproximate: false,
            },
          ]}
          heightClass="h-72"
        />
      </section>
    </div>
  );
};
