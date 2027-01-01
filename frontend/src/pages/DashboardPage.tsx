import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  BarChart3,
  Bell,
  Box,
  Camera,
  CheckCircle2,
  ChevronDown,
  Compass,
  Cpu,
  FilePlus2,
  FolderKanban,
  Inbox,
  LogOut,
  MapPin,
  PackageSearch,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  UserCircle,
} from "lucide-react";
import heroRecoveryImg from "../assets/hero-recovery.jpg";
import promoCampusImg from "../assets/promo-campus.jpg";
import { useAuth } from "../context/AuthContext";
import { useRealtimeSync } from "../hooks/useRealtimeSync";
import { AuthImage } from "../components/common/AuthImage";
import { itemService } from "../services/itemService";
import { matchService } from "../services/matchService";
import { notificationService } from "../services/notificationService";
import { authService } from "../services/authService";
import type {
  FoundItemMatchNotice,
  HealthResponse,
  Item,
  LostItemInboxOverview,
  MatchItemSummary,
  NotificationItem,
  SmartMatchAlertDetails,
} from "../types";
import { AlertBanner } from "../components/common/AlertBanner";
import { EmptyState } from "../components/common/EmptyState";
import { LoadingSkeleton } from "../components/common/LoadingSkeleton";
import { StatusBadge } from "../components/common/StatusBadge";
import { formatDateTime, formatScorePercent, formatTierLabel } from "../utils/format";
import { areFrontendCategoriesCompatible } from "../utils/category";
import { parseApiError } from "../utils/error";

export const DashboardPage: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<Item[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [lostMatches, setLostMatches] = useState<MatchItemSummary[]>([]);
  const [foundMatchNotices, setFoundMatchNotices] = useState<FoundItemMatchNotice[]>([]);
  const [inboxItems, setInboxItems] = useState<LostItemInboxOverview[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const avatarRef = useRef<HTMLDivElement | null>(null);
  const itemsRef = useRef<Item[]>([]);
  itemsRef.current = items;

  useEffect(() => {
    const closeMenu = (ev: MouseEvent) => {
      if (avatarRef.current && !avatarRef.current.contains(ev.target as Node)) {
        setAvatarOpen(false);
      }
    };
    document.addEventListener("mousedown", closeMenu);
    return () => document.removeEventListener("mousedown", closeMenu);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      itemService.listMyItems({ page: 1, page_size: 100 }),
      notificationService.list(10, 0),
      matchService
        .getMyMatches()
        .catch(() => ({ lost_matches: [], found_matches: [] })),
      typeof matchService.getLostItemsInbox === "function"
        ? Promise.resolve(matchService.getLostItemsInbox()).catch(() => ({ items: [] }))
        : Promise.resolve({ items: [] }),
      authService.getHealth().catch(() => null),
    ])
      .then(([itemRes, notifRes, matchRes, inboxRes, healthRes]) => {
        if (!active) return;
        setItems(itemRes.items);
        setNotifications(notifRes.items);
        setUnreadCount(notifRes.unread_count);
        setLostMatches(
          (matchRes.lost_matches || []).filter((m) =>
            areFrontendCategoriesCompatible(
              m.lost_item_preview?.category,
              m.found_item_preview?.category,
              m.lost_item_preview?.item_name,
              m.found_item_preview?.item_name,
              m.lost_item_preview?.description,
              m.found_item_preview?.description
            )
          )
        );
        setFoundMatchNotices(
          (matchRes.found_matches || []).filter((n) => {
            const myFound = itemRes.items.find((i) => i.id === n.found_item_id);
            return areFrontendCategoriesCompatible(
              n.lost_item_category,
              myFound?.category,
              n.lost_item_name,
              myFound?.item_name || n.found_item_name,
              undefined,
              myFound?.description
            );
          })
        );
        setInboxItems(inboxRes.items || []);
        setHealth(healthRes);
      })
      .catch((err) => {
        if (active) setError(parseApiError(err).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const silentRefreshDashboard = useCallback(async () => {
    try {
      const [notifRes, matchRes, inboxRes] = await Promise.all([
        Promise.resolve(notificationService.list(10, 0)).catch(() => null),
        Promise.resolve(matchService.getMyMatches()).catch(() => null),
        typeof matchService.getLostItemsInbox === "function"
          ? Promise.resolve(matchService.getLostItemsInbox()).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (notifRes) {
        setNotifications(notifRes.items);
        setUnreadCount(notifRes.unread_count);
      }
      if (matchRes) {
        setLostMatches(
          (matchRes.lost_matches || []).filter((m) =>
            areFrontendCategoriesCompatible(
              m.lost_item_preview?.category,
              m.found_item_preview?.category,
              m.lost_item_preview?.item_name,
              m.found_item_preview?.item_name,
              m.lost_item_preview?.description,
              m.found_item_preview?.description
            )
          )
        );
        setFoundMatchNotices(
          (matchRes.found_matches || []).filter((n) => {
            const myFound = itemsRef.current.find((i) => i.id === n.found_item_id);
            return areFrontendCategoriesCompatible(
              n.lost_item_category,
              myFound?.category,
              n.lost_item_name,
              myFound?.item_name || n.found_item_name,
              undefined,
              myFound?.description
            );
          })
        );
      }
      if (inboxRes) {
        setInboxItems(inboxRes.items || []);
      }
    } catch {
      // Ignore transient refresh failures
    }
  }, []);

  useRealtimeSync({
    enabled: Boolean(user),
    onHandoverUpdate: silentRefreshDashboard,
    onNotificationsUpdate: silentRefreshDashboard,
    onChatUpdate: silentRefreshDashboard,
  });

  const lostItemsList = items.filter((i) => i.report_type === "lost");
  const lostCount = lostItemsList.length;
  const foundCount = items.filter((i) => i.report_type === "found").length;
  const matchedCount = Math.max(
    items.filter((i) => i.status === "matched").length,
    lostMatches.length + foundMatchNotices.length
  );
  const returnedCount = items.filter((i) => i.status === "returned").length;

  const smartMatchAlerts = notifications.filter(
    (n) => n.notification_type === "potential_match" && !n.is_read
  );
  const primaryAlert = smartMatchAlerts[0] || notifications.find(
    (n) => n.notification_type === "potential_match"
  ) || null;
  const primaryAlertDetails: SmartMatchAlertDetails | null =
    primaryAlert?.extra_data &&
    "alert_kind" in primaryAlert.extra_data &&
    primaryAlert.extra_data.alert_kind === "smart_match"
      ? (primaryAlert.extra_data as SmartMatchAlertDetails)
      : null;

  const primaryMatchedLostItem = primaryAlertDetails
    ? items.find((i) => i.id === primaryAlertDetails.lost_item_id) || null
    : lostMatches[0]
    ? items.find((i) => i.id === lostMatches[0].lost_item_id) || null
    : null;

  const userInitials = (user?.full_name || "U")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("");

  return (
    <div className="space-y-6">
      {/* Top Personalized Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#141236] sm:text-3xl">
            Hello, {user?.full_name || "User"}! <span aria-hidden="true">👋</span>
          </h1>
          <p className="mt-0.5 text-sm text-[#5E5A80]">
            Let&apos;s find what you&apos;re looking for...
          </p>
        </div>

        <div className="flex items-center gap-3">
          {health && (
            <div className="hidden items-center gap-2 rounded-xl border border-[#E7E3F8] bg-white px-3 py-2 text-xs shadow-sm sm:inline-flex">
              <Cpu className="h-4 w-4 text-[#6D28D9]" />
              <span className="font-medium text-slate-600">AI Models:</span>
              {health.models_available.clip && health.models_available.semantic ? (
                <span className="font-semibold text-emerald-700">Ready (CLIP + MiniLM)</span>
              ) : (
                <span className="font-semibold text-amber-700">
                  Weights not cached ({health.model_loading_mode})
                </span>
              )}
            </div>
          )}

          <Link
            to="/notifications"
            aria-label="Notifications"
            className="relative hidden h-10 w-10 items-center justify-center rounded-full border border-[#E7E3F8] bg-white text-[#171645] shadow-sm transition hover:bg-[#F5F3FF] lg:flex"
          >
            <Bell className="h-4 w-4" />
            {unreadCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                {unreadCount}
              </span>
            )}
          </Link>

          <div className="relative hidden lg:block" ref={avatarRef}>
            <button
              type="button"
              onClick={() => setAvatarOpen((o) => !o)}
              aria-label="Account menu"
              className="flex items-center gap-2 rounded-full border border-[#E7E3F8] bg-white py-1 pl-1 pr-2.5 shadow-sm transition hover:bg-[#F5F3FF]"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#7C3AED] to-[#4338CA] text-xs font-bold text-white">
                {userInitials || <UserCircle className="h-4 w-4" />}
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
            </button>
            {avatarOpen && (
              <div className="absolute right-0 z-40 mt-2 w-56 rounded-2xl border border-[#E7E3F8] bg-white p-2 shadow-xl">
                <div className="border-b border-slate-100 px-3 py-2 text-xs">
                  <p className="truncate font-bold text-[#141236]">{user?.full_name}</p>
                  <p className="truncate text-slate-500">{user?.email}</p>
                </div>
                <Link
                  to="/profile"
                  onClick={() => setAvatarOpen(false)}
                  className="mt-1 flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-[#F5F3FF]"
                >
                  <Settings className="h-3.5 w-3.5 text-[#6D28D9]" />
                  Profile &amp; Settings
                </Link>
                <Link
                  to="/report-lost"
                  onClick={() => setAvatarOpen(false)}
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-[#F5F3FF]"
                >
                  <FilePlus2 className="h-3.5 w-3.5 text-[#6D28D9]" />
                  Report Lost Item
                </Link>
                <Link
                  to="/report-found"
                  onClick={() => setAvatarOpen(false)}
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-[#F5F3FF]"
                >
                  <PackageSearch className="h-3.5 w-3.5 text-[#6D28D9]" />
                  Report Found Item
                </Link>
                <Link
                  to="/search"
                  onClick={() => setAvatarOpen(false)}
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-[#F5F3FF]"
                >
                  <Compass className="h-3.5 w-3.5 text-[#6D28D9]" />
                  AI Discovery
                </Link>
                {user?.role === "admin" && (
                  <Link
                    to="/admin"
                    onClick={() => setAvatarOpen(false)}
                    className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-[#F5F3FF]"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-[#6D28D9]" />
                    Admin Console
                  </Link>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    setAvatarOpen(false);
                    await logout();
                    navigate("/login");
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {error && <AlertBanner variant="error" message={error} />}

      {/* Premium Purple / Navy Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-[#1A164B] via-[#2F2379] to-[#4A329D] text-white shadow-[0_20px_50px_-20px_rgba(49,36,122,0.75)]">
        <div className="pointer-events-none absolute -left-16 -top-16 h-64 w-64 rounded-full bg-[#7C3AED]/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 right-1/4 h-64 w-64 rounded-full bg-[#38BDF8]/15 blur-3xl" />

        <div className="relative grid items-center gap-6 px-6 py-7 sm:px-9 lg:grid-cols-12 lg:py-8">
          <div className="space-y-4 lg:col-span-6">
            <div>
              <h2 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
                FindIt{" "}
                <span className="bg-gradient-to-r from-[#C4B5FD] via-[#8B5CF6] to-[#60A5FA] bg-clip-text text-transparent">
                  AI
                </span>
              </h2>
              <p className="mt-1.5 text-lg font-bold leading-snug text-white sm:text-xl">
                AI-Powered Lost &amp; Found Recovery Platform
              </p>
              <p className="mt-1.5 text-xs font-medium tracking-wide text-indigo-100/85 sm:text-sm">
                Report &bull; Match &bull; Connect &bull; Recover
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/report-lost"
                className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-[#4C1D95] shadow-lg transition hover:bg-violet-50 hover:scale-[1.01]"
              >
                <Camera className="h-4 w-4 text-[#6D28D9]" />
                Report a Lost Item &rarr;
              </Link>
              <Link
                to="/report-found"
                className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white backdrop-blur transition hover:bg-white/20"
              >
                <PackageSearch className="h-3.5 w-3.5" />
                Report Found Item
              </Link>
            </div>
          </div>

          <div className="relative flex flex-col items-center justify-center gap-3 sm:flex-row lg:col-span-6">
            <img
              src={heroRecoveryImg}
              alt="FindIt AI recovery illustration featuring backpack, wallet, smartphone, ID card and location pin"
              className="max-h-52 w-auto rounded-2xl object-contain mix-blend-lighten drop-shadow-[0_12px_30px_rgba(124,58,237,0.35)] sm:max-h-56"
            />
            <div className="hidden text-center sm:block lg:text-left">
              <p className="text-sm font-semibold italic leading-relaxed text-violet-100">
                Together,
                <br />
                let&apos;s bring
                <br />
                lost items home!
              </p>
              <div className="mx-auto mt-1 h-0.5 w-16 rounded-full bg-gradient-to-r from-violet-400 to-indigo-300 lg:mx-0" />
            </div>
          </div>
        </div>
      </section>

      {/* Row 2: Smart Match Alert + Quick Stats */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Smart Match Alert Card */}
        <section className="relative overflow-hidden rounded-2xl border border-[#F2D5EE] bg-gradient-to-br from-white via-[#FCF7FF] to-[#FFF0F6] p-6 shadow-[0_10px_30px_-14px_rgba(124,58,237,0.18)] lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="h-5 w-5 text-amber-500" />
              <h2 className="text-lg font-extrabold text-[#141236]">Smart Match Alert</h2>
              {smartMatchAlerts.length > 0 && (
                <span className="rounded-full bg-gradient-to-r from-[#7C3AED] to-[#6366F1] px-2.5 py-0.5 text-[11px] font-bold text-white">
                  New
                </span>
              )}
            </div>
            {smartMatchAlerts.length > 0 && (
              <Link
                to="/notifications"
                className="text-xs font-semibold text-[#6D28D9] hover:underline"
              >
                Smart Match Alerts ({smartMatchAlerts.length} unread)
              </Link>
            )}
          </div>

          {loading ? (
            <div className="mt-4">
              <LoadingSkeleton lines={3} />
            </div>
          ) : primaryAlert ? (
            (() => {
              const sm = primaryAlertDetails;
              const matchFromLost = primaryAlert.related_match_id
                ? lostMatches.find((m) => m.match_id === primaryAlert.related_match_id) || null
                : null;
              const pct =
                sm?.similarity_percent ??
                (matchFromLost ? Math.round(matchFromLost.overall_score * 100) : null);
              const priorityLabel =
                sm?.priority_label ||
                (pct !== null && pct >= 75 ? "HIGH" : pct !== null && pct >= 55 ? "MEDIUM" : null);
              const targetUrl =
                sm?.inbox_path ||
                (primaryAlert.related_item_id
                  ? `/inbox/${primaryAlert.related_item_id}`
                  : primaryAlert.related_match_id
                  ? `/matches/${primaryAlert.related_match_id}`
                  : "/notifications");

              return (
                <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1 space-y-3">
                    <p className="text-sm font-semibold leading-snug text-[#141236]">
                      {sm?.lost_item_name ? (
                        <>
                          A possible match for your lost item &ldquo;{sm.lost_item_name}&rdquo; has
                          been found!
                        </>
                      ) : (
                        primaryAlert.title
                      )}
                    </p>
                    {!sm?.lost_item_name && (
                      <p className="line-clamp-2 text-xs text-slate-600">{primaryAlert.message}</p>
                    )}

                    {(pct !== null || priorityLabel) && (
                      <div className="inline-flex flex-wrap items-center gap-4 rounded-xl border border-[#EBDDFB] bg-white/85 px-3.5 py-2.5 text-xs">
                        {pct !== null && (
                          <div>
                            <p className="text-[11px] font-medium text-slate-500">AI Similarity</p>
                            <p className="text-xl font-extrabold text-[#141236]">{pct}%</p>
                          </div>
                        )}
                        {pct !== null && priorityLabel && (
                          <div className="h-8 w-px bg-[#E7E3F8]" />
                        )}
                        {priorityLabel && (
                          <div>
                            <p className="text-[11px] font-medium text-slate-500">Priority</p>
                            <StatusBadge
                              value={sm?.match_priority || priorityLabel.toLowerCase()}
                              label={priorityLabel.toUpperCase()}
                            />
                          </div>
                        )}
                      </div>
                    )}

                    <div className="pt-0.5">
                      <Link to={targetUrl} className="btn-primary rounded-full px-5 py-2 text-xs">
                        View Match &rarr;
                      </Link>
                    </div>
                  </div>

                  {primaryMatchedLostItem?.has_image && (
                    <AuthImage
                      itemId={primaryMatchedLostItem.id}
                      hasImage={primaryMatchedLostItem.has_image}
                      imageUrl={primaryMatchedLostItem.image_url}
                      alt={primaryMatchedLostItem.item_name}
                      className="h-28 w-28 shrink-0 rounded-2xl border border-[#E7E3F8] bg-white object-cover shadow-sm"
                    />
                  )}
                </div>
              );
            })()
          ) : lostMatches.length > 0 ? (
            <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1 space-y-3">
                <p className="text-sm font-semibold text-[#141236]">
                  Potential match detected for &ldquo;
                  {lostMatches[0].lost_item_preview?.item_name ||
                    `Lost Item #${lostMatches[0].lost_item_id}`}
                  &rdquo;
                </p>
                <div className="inline-flex items-center gap-4 rounded-xl border border-[#EBDDFB] bg-white/85 px-3.5 py-2.5 text-xs">
                  <div>
                    <p className="text-[11px] text-slate-500">AI Similarity</p>
                    <p className="text-xl font-extrabold text-[#141236]">
                      {formatScorePercent(lostMatches[0].overall_score)}
                    </p>
                  </div>
                  <div className="h-8 w-px bg-[#E7E3F8]" />
                  <div>
                    <p className="text-[11px] text-slate-500">Tier</p>
                    <StatusBadge
                      value={lostMatches[0].candidate_tier}
                      label={formatTierLabel(lostMatches[0].candidate_tier)}
                    />
                  </div>
                </div>
                <div>
                  <Link
                    to={`/inbox/${lostMatches[0].lost_item_id}`}
                    className="btn-primary rounded-full px-5 py-2 text-xs"
                  >
                    View Match &rarr;
                  </Link>
                </div>
              </div>
              {lostMatches[0].lost_item_preview?.has_image && (
                <AuthImage
                  itemId={lostMatches[0].lost_item_id}
                  hasImage={lostMatches[0].lost_item_preview.has_image}
                  imageUrl={lostMatches[0].lost_item_preview.image_url}
                  alt={lostMatches[0].lost_item_preview.item_name}
                  className="h-28 w-28 shrink-0 rounded-2xl border border-[#E7E3F8] bg-white object-cover shadow-sm"
                />
              )}
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <p className="text-sm text-slate-600">
                No active match alerts yet. Report a lost item or run AI Discovery to scan
                newly submitted found items.
              </p>
              <Link to="/search" className="btn-secondary text-xs">
                <Compass className="h-3.5 w-3.5 text-[#6D28D9]" />
                Run AI Discovery
              </Link>
            </div>
          )}
        </section>

        {/* Quick Stats Card */}
        <section className="card flex flex-col justify-between lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-[#141236]">
              <BarChart3 className="h-5 w-5 text-[#6D28D9]" />
              Quick Stats
            </h2>
            <Link
              to="/my-reports"
              className="text-xs font-semibold text-[#5B4DF6] hover:underline"
            >
              View Details &rarr;
            </Link>
          </div>

          {loading ? (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <LoadingSkeleton key={i} lines={1} />
              ))}
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                {
                  label: "Lost Reports",
                  value: lostCount,
                  icon: ShoppingBag,
                  bg: "bg-[#F3EEFF]",
                  iconBg: "bg-[#7C3AED] text-white",
                },
                {
                  label: "Found Reports",
                  value: foundCount,
                  icon: Box,
                  bg: "bg-[#EAFBF2]",
                  iconBg: "bg-[#16A34A] text-white",
                },
                {
                  label: "Matches",
                  value: matchedCount,
                  icon: Sparkles,
                  bg: "bg-[#EEF4FF]",
                  iconBg: "bg-[#6D28D9] text-white",
                },
                {
                  label: "Returned Items",
                  value: returnedCount,
                  icon: CheckCircle2,
                  bg: "bg-[#E7FAF1]",
                  iconBg: "bg-[#059669] text-white",
                },
              ].map((stat) => {
                const Icon = stat.icon;
                return (
                  <div
                    key={stat.label}
                    className={`flex flex-col items-center justify-center rounded-2xl ${stat.bg} px-3 py-5 text-center transition hover:scale-[1.02]`}
                  >
                    <div
                      className={`mb-2.5 flex h-10 w-10 items-center justify-center rounded-xl shadow-sm ${stat.iconBg}`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <p className="text-2xl font-extrabold text-[#141236]">{stat.value}</p>
                    <p className="mt-0.5 text-[11px] font-semibold text-slate-600">{stat.label}</p>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Row 3: Your Lost Items + Purple Twilight Promo Card */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="card space-y-4 lg:col-span-8">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-[#141236]">
              <ShoppingBag className="h-5 w-5 text-[#6D28D9]" />
              Your Lost Items
            </h2>
            <Link
              to="/my-reports"
              className="text-xs font-semibold text-[#5B4DF6] hover:underline"
            >
              View All &rarr;
            </Link>
          </div>

          {loading ? (
            <LoadingSkeleton lines={3} />
          ) : lostItemsList.length === 0 ? (
            <EmptyState
              icon={FolderKanban}
              title="No lost items reported yet"
              description="Submit a lost item with photos and details so FindIt AI can search for matches."
              action={
                <Link to="/report-lost" className="btn-primary text-xs">
                  Report a Lost Item
                </Link>
              }
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {lostItemsList.slice(0, 4).map((item) => (
                <Link
                  key={`lost-card-${item.id}`}
                  to={`/items/${item.id}`}
                  className="group flex flex-col justify-between rounded-2xl border border-[#ECE8FA] bg-[#FAF9FE] p-3 transition hover:border-[#7C3AED]/45 hover:bg-white hover:shadow-md"
                >
                  <div>
                    <div className="overflow-hidden rounded-xl border border-[#E7E3F8] bg-white">
                      <AuthImage
                        itemId={item.id}
                        hasImage={item.has_image}
                        imageUrl={item.image_url}
                        alt={item.item_name}
                        className="h-28 w-full object-cover transition duration-300 group-hover:scale-105"
                      />
                    </div>
                    <p className="mt-2.5 truncate text-sm font-bold text-[#141236] group-hover:text-[#6D28D9]">
                      {item.item_name}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Lost: {formatDateTime(item.event_time || item.reported_at)}
                    </p>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <StatusBadge value={item.status} />
                    <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#5B4DF6]">
                      Details
                      <ArrowRight className="h-3 w-3" />
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Bottom-Right Twilight Feature / Promo Card */}
        <section className="relative flex flex-col justify-between overflow-hidden rounded-2xl bg-[#271C63] text-white shadow-[0_16px_40px_-16px_rgba(39,28,99,0.7)] lg:col-span-4">
          <img
            src={promoCampusImg}
            alt="FindIt AI campus recovery highlight"
            className="absolute inset-0 h-full w-full object-cover opacity-55"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#1F1750]/85 via-[#302175]/75 to-[#1B1344]/95" />

          <div className="relative flex flex-1 flex-col items-center justify-center p-6 text-center space-y-3">
            <p className="text-sm font-bold tracking-wide text-violet-200">FindIt AI</p>
            <h3 className="text-2xl font-extrabold leading-tight text-white">
              Recover More.
              <br />
              Stress Less.
            </h3>
            <span className="inline-block rounded-full bg-white px-4 py-1 text-xs font-bold text-[#4C1D95] shadow">
              Smarter. Together.
            </span>

            <div className="flex flex-wrap justify-center gap-2 pt-3">
              <Link
                to="/search"
                className="rounded-xl bg-white/15 px-3 py-1.5 text-[11px] font-semibold text-white backdrop-blur transition hover:bg-white/25"
              >
                AI Discovery
              </Link>
              <Link
                to="/recovery-points"
                className="rounded-xl bg-white/15 px-3 py-1.5 text-[11px] font-semibold text-white backdrop-blur transition hover:bg-white/25"
              >
                Recovery &amp; QR
              </Link>
            </div>
          </div>
        </section>
      </div>

      {/* Preserved Real Workflows: My Lost Items & Potential Finders (Grouped Inbox) */}
      {!loading && inboxItems.length > 0 && (
        <section className="card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-[#141236]">
                <Inbox className="h-5 w-5 text-[#6D28D9]" />
                My Lost Items &amp; Potential Finders
              </h2>
              <p className="text-xs text-slate-600">
                All potential Found Item matches grouped under each of your Lost Items.
              </p>
            </div>
            <Link to="/inbox" className="text-xs font-semibold text-[#5B4DF6] hover:underline">
              Open Full Match Inbox &rarr;
            </Link>
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {inboxItems.map((li) => (
              <div
                key={`inbox-li-${li.lost_item_id}`}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-[#ECE8FA] bg-[#FAF9FE] p-3.5 transition hover:border-[#7C3AED]/40 hover:bg-white"
              >
                <div className="flex gap-3">
                  <AuthImage
                    itemId={li.lost_item_id}
                    hasImage={li.has_image}
                    imageUrl={li.image_url}
                    alt={li.item_name}
                    className="h-16 w-16 shrink-0 rounded-xl border border-[#E7E3F8] object-cover"
                  />
                  <div className="min-w-0 flex-1 space-y-1 text-xs">
                    <p className="truncate text-sm font-bold text-[#141236]">
                      {li.item_name}{" "}
                      <span className="font-normal text-slate-500">#{li.lost_item_id}</span>
                    </p>
                    <p className="font-semibold text-[#6D28D9]">
                      {li.total_matches} Potential{" "}
                      {li.total_matches === 1 ? "Finder" : "Finders"}
                    </p>
                    <p className="text-slate-600">
                      Highest Score:{" "}
                      <strong>
                        {li.highest_score !== null && li.highest_score !== undefined
                          ? formatScorePercent(li.highest_score)
                          : "—"}
                      </strong>{" "}
                      &bull; Contacted: <strong>{li.contacted_finders}</strong> &bull; Pending:{" "}
                      <strong>{li.pending_conversations}</strong>
                    </p>
                  </div>
                </div>
                <Link
                  to={`/inbox/${li.lost_item_id}`}
                  className="btn-secondary w-full justify-center py-1.5 text-xs"
                >
                  Open Match Inbox
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Preserved Real Workflows: Detected Potential Matches */}
      {!loading && (lostMatches.length > 0 || foundMatchNotices.length > 0) && (
        <section className="card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-[#141236]">
                <Sparkles className="h-5 w-5 text-[#6D28D9]" />
                Detected Potential Matches
              </h2>
              <p className="text-xs text-slate-600">
                Real Phase 1 AI matches detected automatically across users. Inspect candidate
                evidence or coordinate handover directly.
              </p>
            </div>
            <Link to="/search" className="text-xs font-semibold text-[#5B4DF6] hover:underline">
              Open AI Discovery &rarr;
            </Link>
          </div>

          {lostMatches.length > 0 && (
            <div className="grid gap-4 lg:grid-cols-2">
              {lostMatches.slice(0, 4).map((m) => {
                const ownerLostItem = items.find((i) => i.id === m.lost_item_id) || null;
                return (
                  <div
                    key={m.match_id}
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-[#DDD6FE] bg-[#F7F5FF]/70 p-4"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wider text-[#6D28D9]">
                            Potential Match Candidate
                          </p>
                          <h3 className="text-sm font-bold text-[#141236]">
                            {m.found_item_preview?.item_name || `Found Report #${m.found_item_id}`}{" "}
                            <span className="font-normal text-slate-500">
                              (for {ownerLostItem?.item_name || `Lost #${m.lost_item_id}`})
                            </span>
                          </h3>
                        </div>
                        <div className="text-right">
                          <span className="text-lg font-extrabold text-[#141236]">
                            {formatScorePercent(m.overall_score)}
                          </span>
                          <div className="mt-0.5 flex flex-wrap justify-end gap-1">
                            <StatusBadge
                              value={m.candidate_tier}
                              label={formatTierLabel(m.candidate_tier)}
                            />
                            <StatusBadge value={m.status} />
                            {m.handover?.handover_completed && (
                              <StatusBadge value="completed" label="Handover Completed" />
                            )}
                          </div>
                        </div>
                      </div>

                      {m.handover?.handover_completed ? (
                        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800">
                          Handover Completed &mdash; Both Owner and Finder confirmed physical handover.
                        </p>
                      ) : m.handover?.owner_handover_confirmed &&
                        !m.handover?.finder_handover_confirmed ? (
                        <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900">
                          Waiting for the other participant&apos;s confirmation.
                        </p>
                      ) : null}

                      {m.found_item_preview && (
                        <p className="text-xs text-slate-700">
                          {m.found_item_preview.description}
                          {m.found_item_preview.color ? ` • Color: ${m.found_item_preview.color}` : ""}
                        </p>
                      )}

                      {m.location_context?.found_location?.location_name && (
                        <p className="flex items-center gap-1 text-xs text-slate-600">
                          <MapPin className="h-3.5 w-3.5 text-[#6D28D9]" />
                          Found near: <strong>{m.location_context.found_location.location_name}</strong>
                        </p>
                      )}

                      <p className="line-clamp-2 text-xs text-slate-600">{m.explanation}</p>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <Link
                        to={`/matches/${m.match_id}`}
                        state={{ match: m, lostItem: ownerLostItem }}
                        className="btn-secondary flex-1 py-1.5 text-xs"
                      >
                        Inspect Evidence
                      </Link>
                      <Link
                        to={`/recovery-points?matchId=${m.match_id}`}
                        className="btn-primary flex-1 py-1.5 text-xs"
                      >
                        <MapPin className="h-3.5 w-3.5" />
                        Coordinate Handover
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {foundMatchNotices.length > 0 && (
            <div className="space-y-2">
              {foundMatchNotices.map((fn) => (
                <div
                  key={`found-notice-${fn.match_id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#DDD6FE] bg-[#FAF9FE] p-3.5 text-xs"
                >
                  <div>
                    <p className="font-bold text-[#141236]">
                      Found Report #{fn.found_item_id} ({fn.found_item_name})
                      {fn.lost_item_name
                        ? ` matched Lost Report #${fn.lost_item_id} (${fn.lost_item_name})`
                        : " matched a lost report"}
                    </p>
                    <p className="text-slate-600">
                      {fn.owner_display_name ? (
                        <>
                          Item Owner: <strong>{fn.owner_display_name}</strong> &bull;{" "}
                        </>
                      ) : null}
                      {fn.message} (Match #{fn.match_id} &bull; Score:{" "}
                      {formatScorePercent(fn.overall_score)})
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge value={fn.status} />
                    {fn.handover_completed ? (
                      <StatusBadge value="completed" label="Handover Completed" />
                    ) : fn.finder_handover_confirmed && !fn.owner_handover_confirmed ? (
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                        Waiting for the other participant&apos;s confirmation.
                      </span>
                    ) : null}
                    <Link
                      to={`/matches/${fn.match_id}`}
                      className="btn-secondary py-1 px-2.5 text-xs"
                    >
                      Inspect Match
                    </Link>
                    <Link
                      to={`/recovery-points?matchId=${fn.match_id}`}
                      className="btn-primary py-1 px-2.5 text-xs"
                    >
                      Coordinate Handover
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Recent Activity */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#141236]">Recent Item Reports</h2>
            <Link to="/my-reports" className="text-xs font-semibold text-[#5B4DF6] hover:underline">
              View all &rarr;
            </Link>
          </div>
          <div className="mt-4 space-y-3">
            {loading ? (
              <LoadingSkeleton lines={3} />
            ) : items.length === 0 ? (
              <EmptyState
                icon={FolderKanban}
                title="No reports yet"
                description="Submit a lost or found report to get started."
              />
            ) : (
              items.slice(0, 5).map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#ECE8FA] bg-[#FAF9FE] p-3"
                >
                  <div className="min-w-0">
                    <Link
                      to={`/items/${item.id}`}
                      className="block truncate text-sm font-semibold text-[#141236] hover:text-[#6D28D9]"
                    >
                      {item.item_name}
                    </Link>
                    <p className="truncate text-xs text-slate-500">
                      {item.location || "Location not provided"} &bull;{" "}
                      {formatDateTime(item.reported_at)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <StatusBadge value={item.report_type} />
                    <StatusBadge value={item.status} />
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="card">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#141236]">Recent Notifications</h2>
            <Link
              to="/notifications"
              className="text-xs font-semibold text-[#5B4DF6] hover:underline"
            >
              Open inbox ({unreadCount} unread)
            </Link>
          </div>
          <div className="mt-4 space-y-3">
            {loading ? (
              <LoadingSkeleton lines={3} />
            ) : notifications.length === 0 ? (
              <EmptyState
                icon={Bell}
                title="No notifications yet"
                description="Notifications appear here when new match alerts or handover updates occur."
              />
            ) : (
              notifications.slice(0, 5).map((n) => (
                <div
                  key={n.id}
                  className={`rounded-xl border p-3 ${
                    n.is_read
                      ? "border-[#ECE8FA] bg-white"
                      : "border-[#DDD6FE] bg-[#F5F3FF]/70"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[#141236]">{n.title}</p>
                    {!n.is_read && (
                      <span className="rounded-full bg-[#6D28D9] px-2 py-0.5 text-[10px] font-bold text-white">
                        New
                      </span>
                    )}
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-slate-600">{n.message}</p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
