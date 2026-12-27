import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bell,
  Calendar,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  MapPin,
  MessageSquare,
  ShieldCheck,
} from "lucide-react";
import { notificationService } from "../services/notificationService";
import { useRealtimeSync } from "../hooks/useRealtimeSync";
import type {
  HandoverNotificationDetails,
  NotificationItem,
  SmartMatchAlertDetails,
} from "../types";
import { AlertBanner } from "../components/common/AlertBanner";
import { AuthImage } from "../components/common/AuthImage";
import { EmptyState } from "../components/common/EmptyState";
import { LoadingSkeleton } from "../components/common/LoadingSkeleton";
import { StatusBadge } from "../components/common/StatusBadge";
import { parseApiError } from "../utils/error";
import { formatDateTime } from "../utils/format";

function isSmartMatchAlert(
  extra: HandoverNotificationDetails | SmartMatchAlertDetails | null | undefined
): extra is SmartMatchAlertDetails {
  return Boolean(extra && "alert_kind" in extra && extra.alert_kind === "smart_match");
}

function isHandoverNotification(
  extra: HandoverNotificationDetails | SmartMatchAlertDetails | null | undefined
): extra is HandoverNotificationDetails {
  return Boolean(extra && "recovery_point_name" in extra);
}

export const NotificationsPage: React.FC = () => {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await notificationService.list(50, 0);
      setItems(res.items);
      setUnreadCount(res.unread_count);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, []);

  const silentRefreshNotifications = useCallback(async () => {
    try {
      const res = await Promise.resolve(notificationService.list(50, 0));
      setItems(res.items);
      setUnreadCount(res.unread_count);
      window.dispatchEvent(new CustomEvent("findit:notifications-updated"));
    } catch {
      // Preserve current inbox state on transient network errors
    }
  }, []);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  useRealtimeSync({
    onNotificationsUpdate: silentRefreshNotifications,
  });

  const handleMarkRead = async (id: number) => {
    setBusyId(id);
    setError(null);
    try {
      const updated = await notificationService.markRead(id);
      setItems((prev) => prev.map((n) => (n.id === id ? updated : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
      window.dispatchEvent(new CustomEvent("findit:notifications-updated"));
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAll = async () => {
    setError(null);
    try {
      await notificationService.markAllRead();
      setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
      window.dispatchEvent(new CustomEvent("findit:notifications-updated"));
    } catch (err) {
      setError(parseApiError(err).message);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#141236]">Notifications</h1>
          <p className="text-sm text-slate-600">
            Updates from AI matching, handover coordination, ownership verification, and report
            status changes ({unreadCount} unread).
          </p>
        </div>
        {unreadCount > 0 && (
          <button type="button" onClick={handleMarkAll} className="btn-secondary">
            <CheckCheck className="h-4 w-4" />
            Mark All Read
          </button>
        )}
      </div>

      {error && <AlertBanner variant="error" message={error} />}

      {loading ? (
        <LoadingSkeleton lines={4} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="No notifications yet"
          description="You will see potential match alerts, confirmed handover locations, and verification updates here."
        />
      ) : (
        <div className="space-y-4">
          {items.map((n) => {
            const sm = isSmartMatchAlert(n.extra_data) ? n.extra_data : null;
            const hd = isHandoverNotification(n.extra_data) ? n.extra_data : null;
            const hasCoords =
              hd &&
              typeof hd.latitude === "number" &&
              typeof hd.longitude === "number" &&
              !(hd.latitude === 0 && hd.longitude === 0);

            return (
              <div
                key={n.id}
                className={`card flex flex-col justify-between gap-4 p-4 ${
                  n.is_read
                    ? "bg-white"
                    : sm
                    ? "border-blue-400 bg-violet-50/60 shadow-sm"
                    : "border-violet-300 bg-violet-50/60"
                }`}
              >
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {sm && <Bell className="h-4 w-4 text-[#6D28D9]" />}
                      <h2 className="text-sm font-bold text-[#141236]">{n.title}</h2>
                      <StatusBadge value={n.notification_type} />
                      {sm && (
                        <StatusBadge
                          value={sm.match_priority}
                          label={`Priority: ${sm.priority_label.toUpperCase()}`}
                        />
                      )}
                      {!n.is_read && (
                        <span className="rounded-full bg-[#6D28D9] px-2 py-0.5 text-[10px] font-bold text-white">
                          NEW
                        </span>
                      )}
                      {hd?.is_synthetic_demo && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                          DEMO DATA
                        </span>
                      )}
                    </div>

                    <p className="whitespace-pre-line text-sm text-slate-700">{n.message}</p>

                    {sm && (
                      <div className="mt-2 rounded-xl border border-violet-200 bg-white p-3.5 text-xs space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-[#141236]">
                            Your lost item &ldquo;{sm.lost_item_name}&rdquo; has a potential match.
                          </p>
                          <span className="text-[11px] font-semibold text-slate-500">
                            Match #{sm.match_id}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs">
                          <span className="rounded-md bg-violet-50 px-2.5 py-1 font-bold text-[#141236]">
                            AI Similarity: {sm.similarity_percent}%
                          </span>
                          <span
                            className={`rounded-md px-2.5 py-1 font-bold ${
                              sm.match_priority === "high"
                                ? "bg-emerald-50 text-emerald-800"
                                : "bg-amber-50 text-amber-900"
                            }`}
                          >
                            Priority: {sm.priority_label.toUpperCase()}
                          </span>
                        </div>
                        {sm.found_description && (
                          <p className="text-slate-700">
                            <strong>Found Item Description:</strong> {sm.found_description}
                          </p>
                        )}
                        {sm.found_location && (
                          <p className="flex items-center gap-1 text-slate-700">
                            <MapPin className="h-3.5 w-3.5 text-[#10B981]" />
                            <strong>Found Location:</strong> {sm.found_location}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <Link
                            to={sm.inbox_path || `/inbox/${sm.lost_item_id}`}
                            className="btn-primary px-3 py-1.5 text-xs"
                          >
                            View Match
                          </Link>
                          <Link
                            to={sm.match_path || `/matches/${sm.match_id}`}
                            className="btn-secondary px-3 py-1.5 text-xs"
                          >
                            Inspect Evidence
                          </Link>
                        </div>
                      </div>
                    )}

                    {hd && (
                      <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 text-xs space-y-3">
                        <div className="flex flex-wrap items-start gap-3">
                          {hd.has_item_image && (
                            <AuthImage
                              itemId={hd.item_id}
                              hasImage={hd.has_item_image}
                              imageUrl={hd.item_image_url}
                              alt={hd.item_name}
                              className="h-16 w-16 shrink-0 rounded-lg object-cover border border-slate-200"
                            />
                          )}
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-[#141236]">
                                Match #{hd.match_id}
                              </span>
                              <span className="text-slate-400">&bull;</span>
                              <span className="font-semibold text-[#141236]">
                                Item: {hd.item_name}
                              </span>
                            </div>
                            <p className="flex items-center gap-1 font-semibold text-emerald-900">
                              <MapPin className="h-3.5 w-3.5 shrink-0" />
                              {hd.recovery_point_name}
                            </p>
                            <p className="text-slate-700">
                              <strong>Address:</strong> {hd.address}
                            </p>
                            <p className="text-slate-700">
                              <strong>Landmark:</strong> {hd.landmark}
                            </p>
                            {hasCoords ? (
                              <p className="text-slate-600">
                                <strong>Coordinates:</strong> {hd.latitude!.toFixed(4)},{" "}
                                {hd.longitude!.toFixed(4)}
                              </p>
                            ) : (
                              <p className="text-slate-500">
                                Coordinates unavailable — navigation link unavailable.
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="grid gap-2 border-t border-emerald-200/70 pt-2.5 sm:grid-cols-2">
                          <p className="text-slate-700">
                            <strong>{hd.owner_role}:</strong> {hd.owner_name}
                          </p>
                          <p className="text-slate-700">
                            <strong>{hd.finder_role}:</strong> {hd.finder_name}
                          </p>
                        </div>

                        {hd.schedule_confirmed && hd.handover_scheduled_at ? (
                          <p className="flex items-center gap-1.5 font-semibold text-emerald-900">
                            <Calendar className="h-3.5 w-3.5" />
                            Confirmed Handover Time: {formatDateTime(hd.handover_scheduled_at)}
                          </p>
                        ) : (
                          <p className="text-[11px] text-slate-600">
                            Handover schedule: Not mutually confirmed yet.
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-3 pt-1">
                          {hd.google_maps_url ? (
                            <a
                              href={hd.google_maps_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn-primary px-3 py-1.5 text-xs"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              Open in Google Maps
                            </a>
                          ) : (
                            <span className="rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-500">
                              Google Maps navigation unavailable
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                      <span className="text-slate-500">{formatDateTime(n.created_at)}</span>
                      {n.related_match_id && (
                        <>
                          <Link
                            to={`/matches/${n.related_match_id}/chat`}
                            className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            Open Match Chat
                          </Link>
                          <Link
                            to={`/matches/${n.related_match_id}`}
                            className="font-semibold text-[#6D28D9] hover:underline"
                          >
                            View Match Details
                          </Link>
                          <Link
                            to={`/recovery-points?matchId=${n.related_match_id}`}
                            className="inline-flex items-center gap-1 font-semibold text-[#0F766E] hover:underline"
                          >
                            <MapPin className="h-3.5 w-3.5" />
                            Coordinate Handover
                          </Link>
                          <Link
                            to={`/verification/${n.related_match_id}`}
                            className="inline-flex items-center gap-1 font-semibold text-[#10B981] hover:underline"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Verify Ownership
                          </Link>
                        </>
                      )}
                    </div>
                  </div>

                  {!n.is_read && (
                    <button
                      type="button"
                      disabled={busyId === n.id}
                      onClick={() => handleMarkRead(n.id)}
                      className="btn-secondary shrink-0 px-3 py-1.5 text-xs"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {busyId === n.id ? "Updating..." : "Mark Read"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
