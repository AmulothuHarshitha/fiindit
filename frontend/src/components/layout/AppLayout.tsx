import React, { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Bell,
  ChevronDown,
  Compass,
  FilePlus2,
  FileText,
  Headphones,
  Home,
  Inbox,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  PackageSearch,
  Settings,
  ShieldCheck,
  UserCircle,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useRealtimeSync } from "../../hooks/useRealtimeSync";
import { chatService } from "../../services/chatService";
import { matchService } from "../../services/matchService";
import { notificationService } from "../../services/notificationService";

export const AppLayout: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [chatUnreadCount, setChatUnreadCount] = useState<number>(0);
  const [inboxPendingCount, setInboxPendingCount] = useState<number>(0);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  const loadCounts = React.useCallback(() => {
    notificationService
      .unreadCount()
      .then((res) => {
        setUnreadCount(res.unread_count);
      })
      .catch(() => {
        // Ignore transient count failure
      });

    if (typeof chatService.getUnreadCount === "function") {
      chatService
        .getUnreadCount()
        .then((res) => {
          setChatUnreadCount(res.unread_count || 0);
        })
        .catch(() => {
          // Ignore transient failure
        });
    }

    if (typeof matchService.getLostItemsInbox === "function") {
      Promise.resolve(matchService.getLostItemsInbox())
        .then((res) => {
          const totalMatches = (res?.items || []).reduce(
            (sum, item) => sum + (item.total_matches || 0),
            0
          );
          setInboxPendingCount(totalMatches);
        })
        .catch(() => {
          // Ignore transient failure
        });
    }
  }, []);

  useEffect(() => {
    loadCounts();
    window.addEventListener("findit:notifications-updated", loadCounts);
    return () => {
      window.removeEventListener("findit:notifications-updated", loadCounts);
    };
  }, [location.pathname, loadCounts]);

  useRealtimeSync({
    enabled: Boolean(user),
    onNotificationsUpdate: loadCounts,
    onChatUpdate: loadCounts,
  });

  useEffect(() => {
    const handleOutside = (ev: MouseEvent) => {
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(ev.target as Node)
      ) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const handleLogout = async () => {
    setProfileMenuOpen(false);
    await logout();
    navigate("/login");
  };

  const navItems = [
    { to: "/dashboard", label: "Dashboard", icon: Home },
    { to: "/my-reports", label: "My Reports", icon: FileText },
    {
      to: "/inbox",
      label: "Lost Item Inbox",
      icon: Inbox,
      badge: inboxPendingCount > 0 ? inboxPendingCount : undefined,
    },
    { to: "/recovery-points", label: "Recovery Points", icon: MapPin },
    {
      to: "/notifications",
      label: "Notifications",
      icon: Bell,
      badge: unreadCount > 0 ? unreadCount : undefined,
    },
    {
      to: "/chat",
      label: "Chat",
      icon: MessageSquare,
      badge: chatUnreadCount > 0 ? chatUnreadCount : undefined,
    },
    { to: "/profile", label: "Settings", icon: Settings },
    { to: "/help", label: "Help & Support", icon: Headphones },
  ];

  if (user?.role === "admin") {
    navItems.push({
      to: "/admin",
      label: "Admin Console",
      icon: ShieldCheck,
    });
  }

  const userInitials = (user?.full_name || "U")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");

  const isDashboardRoute = location.pathname === "/dashboard";

  const renderBrandHeader = () => (
    <div className="flex items-center gap-3 px-5 py-5">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#8B5CF6] to-[#4F46E5] shadow-[0_6px_18px_-4px_rgba(139,92,246,0.75)]">
        <MapPin className="h-5 w-5 text-white" />
      </div>
      <div>
        <p className="text-lg font-extrabold tracking-tight text-white leading-tight">
          FindIt <span className="text-[#C4B5FD]">AI</span>
        </p>
        <p className="text-[11px] font-medium text-indigo-200/80">Lost? Not for long!</p>
      </div>
    </div>
  );

  const renderLinks = (onNavigate?: () => void) => (
    <nav className="flex-1 space-y-1.5 overflow-y-auto px-3 py-2">
      {navItems.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            className={({ isActive }) =>
              `flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                isActive
                  ? "bg-gradient-to-r from-[#7C3AED] to-[#5B4DF6] text-white shadow-[0_8px_20px_-6px_rgba(124,58,237,0.7)]"
                  : "text-indigo-100/80 hover:bg-white/10 hover:text-white"
              }`
            }
          >
            <span className="flex items-center gap-3">
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </span>
            {item.badge !== undefined && (
              <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-bold text-white shadow-sm">
                {item.badge}
              </span>
            )}
          </NavLink>
        );
      })}
    </nav>
  );

  const renderPrivacyFooter = (onAction?: () => void) => (
    <div className="space-y-3 p-3.5">
      <div className="relative overflow-hidden rounded-2xl border border-violet-400/25 bg-gradient-to-br from-[#2B256B] via-[#221D57] to-[#171440] p-4 text-center shadow-inner">
        <div className="pointer-events-none absolute -right-4 -top-4 h-16 w-16 rounded-full bg-violet-500/20 blur-xl" />
        <div className="mx-auto mb-2.5 flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400/25 to-violet-500/30 ring-1 ring-white/20">
          <ShieldCheck className="h-6 w-6 text-emerald-300" />
        </div>
        <p className="text-xs font-bold tracking-wide text-white">
          Safe &bull; Secure &bull; Private
        </p>
        <p className="mt-1 text-[11px] text-indigo-200/80">Your privacy is our priority</p>
      </div>

      <div className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-white">{user?.full_name}</p>
          <p className="truncate text-[10px] text-indigo-200/70">{user?.email}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            onAction?.();
            void handleLogout();
          }}
          title="Sign Out"
          aria-label="Sign Out"
          className="rounded-lg bg-white/10 p-2 text-indigo-100 transition hover:bg-rose-500/80 hover:text-white"
        >
          <LogOut className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F4F3FB] text-[#141236]">
      {/* Desktop Fixed-Feel Dark Navy-Indigo Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col bg-gradient-to-b from-[#171645] via-[#121138] to-[#0D0C2B] text-white shadow-xl lg:flex">
        {renderBrandHeader()}
        {renderLinks()}
        {renderPrivacyFooter()}
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-[1200] flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#0D0C2B]/65 backdrop-blur-xs"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-10 flex w-72 flex-col bg-gradient-to-b from-[#171645] via-[#121138] to-[#0D0C2B] text-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pr-3">
              {renderBrandHeader()}
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg p-1.5 text-indigo-100 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderLinks(() => setDrawerOpen(false))}
            {renderPrivacyFooter(() => setDrawerOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Header */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[#E7E3F8] bg-white/90 px-4 py-3 backdrop-blur sm:px-6 lg:hidden">
          <button
            type="button"
            aria-label="Open navigation"
            onClick={() => setDrawerOpen(true)}
            className="rounded-xl p-2 text-[#171645] hover:bg-[#EDE9FE]"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-base font-extrabold text-[#171645]">
            FindIt <span className="text-[#6D28D9]">AI</span>
          </span>
          <NavLink
            to="/notifications"
            aria-label="Notifications"
            className="relative rounded-xl p-2 text-[#171645] hover:bg-[#EDE9FE]"
          >
            <Bell className="h-5 w-5" />
            {unreadCount > 0 && (
              <span className="absolute right-1 top-1 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                {unreadCount}
              </span>
            )}
          </NavLink>
        </header>

        {/* Subpage Top Quick Header (Dashboard renders the full greeting hero bar itself) */}
        {!isDashboardRoute && (
          <header className="hidden items-center justify-between border-b border-[#E7E3F8] bg-white/80 px-8 py-3.5 backdrop-blur lg:flex">
            <div className="flex items-center gap-2 text-xs font-medium">
              <Link
                to="/report-lost"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#EDE9FE] px-3 py-1.5 font-semibold text-[#5B21B6] transition hover:bg-[#DDD6FE]"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                Report Lost
              </Link>
              <Link
                to="/report-found"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD8F3] bg-white px-3 py-1.5 font-semibold text-[#2E2A5E] transition hover:bg-[#F7F5FF]"
              >
                <PackageSearch className="h-3.5 w-3.5 text-[#5B4DF6]" />
                Report Found
              </Link>
              <Link
                to="/search"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD8F3] bg-white px-3 py-1.5 font-semibold text-[#2E2A5E] transition hover:bg-[#F7F5FF]"
              >
                <Compass className="h-3.5 w-3.5 text-[#6D28D9]" />
                AI Discovery
              </Link>
            </div>

            <div className="flex items-center gap-3">
              <NavLink
                to="/notifications"
                aria-label="Open notifications"
                className="relative flex h-10 w-10 items-center justify-center rounded-full border border-[#E7E3F8] bg-white text-[#171645] shadow-sm transition hover:bg-[#F5F3FF]"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </NavLink>

              <div className="relative" ref={profileMenuRef}>
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((o) => !o)}
                  className="flex items-center gap-2 rounded-full border border-[#E7E3F8] bg-white py-1 pl-1 pr-2.5 shadow-sm transition hover:bg-[#F5F3FF]"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#7C3AED] to-[#4338CA] text-xs font-bold text-white">
                    {userInitials || <UserCircle className="h-4 w-4" />}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                </button>
                {profileMenuOpen && (
                  <div className="absolute right-0 mt-2 w-52 rounded-2xl border border-[#E7E3F8] bg-white p-2 shadow-xl z-40">
                    <div className="border-b border-slate-100 px-3 py-2 text-xs">
                      <p className="font-bold text-[#141236] truncate">{user?.full_name}</p>
                      <p className="text-slate-500 truncate">{user?.email}</p>
                    </div>
                    <Link
                      to="/profile"
                      onClick={() => setProfileMenuOpen(false)}
                      className="mt-1 flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-[#F5F3FF]"
                    >
                      <Settings className="h-3.5 w-3.5 text-[#6D28D9]" />
                      Profile &amp; Settings
                    </Link>
                    {user?.role === "admin" && (
                      <Link
                        to="/admin"
                        onClick={() => setProfileMenuOpen(false)}
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-[#F5F3FF]"
                      >
                        <ShieldCheck className="h-3.5 w-3.5 text-[#6D28D9]" />
                        Admin Console
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign Out
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>
        )}

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
