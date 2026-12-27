import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../context/AuthContext";
import { DashboardPage } from "../pages/DashboardPage";
import { NotificationsPage } from "../pages/NotificationsPage";
import { matchService } from "../services/matchService";
import { notificationService } from "../services/notificationService";
import { realtimeService, type RealtimeEvent } from "../services/realtimeService";
import { tokenStorage } from "../utils/storage";
import type { NotificationItem } from "../types";

vi.mock("../services/authService", () => ({
  authService: {
    getHealth: vi.fn().mockResolvedValue(null),
    getStoredToken: vi.fn().mockReturnValue("owner-token"),
    me: vi.fn().mockResolvedValue({
      id: 1,
      full_name: "Harshitha Owner",
      email: "owner@example.com",
      role: "user",
      is_active: true,
      created_at: "2026-12-27T08:00:00Z",
    }),
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
  },
}));

vi.mock("../services/itemService", () => ({
  itemService: {
    listMyItems: vi.fn().mockResolvedValue({
      items: [
        {
          id: 12,
          owner_id: 1,
          report_type: "lost",
          item_name: "Black Backpack",
          category: "bag",
          description: "Black laptop backpack",
          color: "black",
          identifying_features: [],
          has_image: false,
          image_url: null,
          status: "active",
          reported_at: "2026-12-27T08:00:00Z",
          created_at: "2026-12-27T08:00:00Z",
        },
      ],
      meta: { page: 1, page_size: 10, total_items: 1, total_pages: 1 },
    }),
    fetchItemImageBlobUrl: vi.fn().mockRejectedValue(new Error("none")),
    fetchAuthorizedImageBlobUrl: vi.fn().mockRejectedValue(new Error("none")),
  },
}));

vi.mock("../services/matchService", () => ({
  matchService: {
    getMyMatches: vi.fn().mockResolvedValue({ lost_matches: [], found_matches: [] }),
    getLostItemsInbox: vi.fn().mockResolvedValue({ items: [] }),
  },
}));

vi.mock("../services/notificationService", () => ({
  notificationService: {
    list: vi.fn(),
    unreadCount: vi.fn().mockResolvedValue({ unread_count: 1 }),
    markRead: vi.fn(),
    markAllRead: vi.fn(),
  },
}));

const SMART_ALERT: NotificationItem = {
  id: 501,
  user_id: 1,
  title: "Possible Match Found!",
  message:
    'A newly reported found item may match your lost item "Black Backpack". AI similarity: 82%. Priority: HIGH. Open your Lost Item Inbox to inspect the match.',
  notification_type: "potential_match",
  related_item_id: 12,
  related_match_id: 20,
  extra_data: {
    alert_kind: "smart_match",
    match_id: 20,
    lost_item_id: 12,
    lost_item_name: "Black Backpack",
    found_item_id: 13,
    similarity_score: 0.82,
    similarity_percent: 82,
    match_priority: "high",
    priority_label: "High",
    found_description: "Dark backpack with a small red keychain",
    found_location: "Campus Bus Stop B",
    created_at: "2026-12-27T09:20:00Z",
    inbox_path: "/inbox/12",
    match_path: "/matches/20",
  },
  is_read: false,
  created_at: "2026-12-27T09:20:00Z",
};

describe("Smart Match Alerts UI & Real-Time SSE Delivery", () => {
  afterEach(() => {
    cleanup();
    tokenStorage.clear();
    vi.clearAllMocks();
  });

  it("renders Smart Match Alert card in NotificationsPage with priority, similarity %, View Match link, and live SSE update", async () => {
    const subscriberCbs: Array<(ev: RealtimeEvent) => void> = [];
    const origSubscribe = realtimeService.subscribe.bind(realtimeService);
    const subSpy = vi.spyOn(realtimeService, "subscribe").mockImplementation((cb) => {
      subscriberCbs.push(cb);
      return origSubscribe(cb);
    });

    vi.mocked(notificationService.list)
      .mockResolvedValueOnce({ items: [], unread_count: 0 })
      .mockResolvedValueOnce({ items: [SMART_ALERT], unread_count: 1 });

    render(
      <MemoryRouter initialEntries={["/notifications"]}>
        <Routes>
          <Route path="/notifications" element={<NotificationsPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText(/No notifications yet/i)).toBeInTheDocument();

    // Push real-time SSE notifications_updated without reloading
    await act(async () => {
      subscriberCbs.forEach((cb) =>
        cb({
          type: "notifications_updated",
          event_id: "evt-smart-1",
          notification_type: "potential_match",
          match_id: 20,
        })
      );
    });

    expect(await screen.findByText("Possible Match Found!")).toBeInTheDocument();
    expect(screen.getAllByText(/Your lost item/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(/AI Similarity: 82%/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(/Priority: HIGH/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Campus Bus Stop B/i)).toBeInTheDocument();

    const viewLink = screen.getByRole("link", { name: /^View Match$/i });
    expect(viewLink).toHaveAttribute("href", "/inbox/12");
    subSpy.mockRestore();
  });

  it("displays unread Smart Match Alerts indicator banner on DashboardPage and updates via SSE", async () => {
    tokenStorage.setToken("owner-token");
    const subscriberCbs: Array<(ev: RealtimeEvent) => void> = [];
    const origSubscribe = realtimeService.subscribe.bind(realtimeService);
    const subSpy = vi.spyOn(realtimeService, "subscribe").mockImplementation((cb) => {
      subscriberCbs.push(cb);
      return origSubscribe(cb);
    });

    vi.mocked(notificationService.list)
      .mockResolvedValueOnce({ items: [], unread_count: 0 })
      .mockResolvedValueOnce({ items: [SMART_ALERT], unread_count: 1 });

    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <AuthProvider>
          <Routes>
            <Route path="/dashboard" element={<DashboardPage />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Hello, Harshitha Owner/i)).toBeInTheDocument();
      expect(subscriberCbs.length).toBeGreaterThan(0);
    });
    expect(screen.queryByText(/Smart Match Alerts/i)).not.toBeInTheDocument();

    await act(async () => {
      subscriberCbs.forEach((cb) =>
        cb({
          type: "notifications_updated",
          event_id: "evt-smart-2",
          notification_type: "potential_match",
          match_id: 20,
        })
      );
    });

    expect(await screen.findByText(/Smart Match Alerts \(1 unread\)/i)).toBeInTheDocument();
    expect(screen.getAllByText("Possible Match Found!").length).toBeGreaterThanOrEqual(1);
    const viewBtn = screen.getAllByRole("link", { name: /^View Match/i })[0];
    expect(viewBtn).toHaveAttribute("href", "/inbox/12");
    subSpy.mockRestore();
    void matchService;
  });
});
