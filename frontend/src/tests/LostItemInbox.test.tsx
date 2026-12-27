import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../context/AuthContext";
import { DashboardPage } from "../pages/DashboardPage";
import { LostItemInboxPage } from "../pages/LostItemInboxPage";
import { authService } from "../services/authService";
import { itemService } from "../services/itemService";
import { matchService } from "../services/matchService";
import { notificationService } from "../services/notificationService";
import { realtimeService, type RealtimeEvent } from "../services/realtimeService";

vi.mock("../services/authService", () => ({
  authService: {
    getStoredToken: vi.fn(() => "test-token"),
    me: vi.fn().mockResolvedValue({
      id: 1,
      full_name: "Rahul Owner",
      email: "rahul@example.com",
      role: "user",
      is_active: true,
      created_at: "2026-12-27T08:00:00Z",
    }),
    getHealth: vi.fn().mockResolvedValue({
      status: "ok",
      app_name: "FindIt AI",
      environment: "development",
      ai_available: true,
      model_loading_mode: "lazy",
      models_available: { clip: true, semantic: true },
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
          id: 10,
          owner_id: 1,
          report_type: "lost",
          item_name: "My Lost Bag",
          category: "bag",
          description: "Black backpack",
          color: "black",
          identifying_features: [],
          has_image: true,
          image_url: "/api/v1/items/10/image",
          location: "Bus Stop A",
          status: "active",
          reported_at: "2026-12-27T08:00:00Z",
          created_at: "2026-12-27T08:00:00Z",
        },
      ],
      meta: { page: 1, page_size: 10, total_items: 1, total_pages: 1 },
    }),
    fetchItemImageBlobUrl: vi.fn().mockResolvedValue("blob:mock-item-image"),
    fetchAuthorizedImageBlobUrl: vi.fn().mockResolvedValue("blob:mock-found-thumb"),
  },
}));

vi.mock("../services/matchService", () => ({
  matchService: {
    getMyMatches: vi.fn().mockResolvedValue({ lost_matches: [], found_matches: [] }),
    getLostItemsInbox: vi.fn(),
    getLostItemMatchInbox: vi.fn(),
  },
}));

vi.mock("../services/notificationService", () => ({
  notificationService: {
    list: vi.fn().mockResolvedValue({ items: [], unread_count: 0 }),
    unreadCount: vi.fn().mockResolvedValue({ unread_count: 0 }),
  },
}));

const BAG_OVERVIEW = {
  lost_item_id: 10,
  item_name: "My Lost Bag",
  category: "bag",
  color: "black",
  item_status: "active" as const,
  has_image: true,
  image_url: "/api/v1/items/10/image",
  total_matches: 2,
  highest_score: 0.89,
  contacted_finders: 1,
  pending_conversations: 1,
  unread_messages: 1,
  high_matches: 1,
  medium_matches: 1,
  low_matches: 0,
  reported_at: "2026-12-27T08:00:00Z",
};

const PHONE_OVERVIEW = {
  lost_item_id: 11,
  item_name: "My Lost Phone",
  category: "phone",
  color: "silver",
  item_status: "active" as const,
  has_image: false,
  image_url: null,
  total_matches: 1,
  highest_score: 0.58,
  contacted_finders: 0,
  pending_conversations: 1,
  unread_messages: 0,
  high_matches: 0,
  medium_matches: 1,
  low_matches: 0,
  reported_at: "2026-12-27T07:30:00Z",
};

const BAG_DETAIL = {
  lost_item: BAG_OVERVIEW,
  candidates: [
    {
      match_id: 201,
      lost_item_id: 10,
      found_item_id: 501,
      found_item_name: "Dark Backpack near Gate",
      found_item_description: "Dark backpack with small red keychain.",
      found_item_category: "bag",
      found_item_color: "black",
      has_found_image: true,
      found_item_image_url: "/api/v1/matching/inbox/10/matches/201/found-image",
      finder_display_name: "Priya Demo",
      overall_score: 0.89,
      priority_level: "high",
      priority_label: "High Match",
      explanation: "Strong CLIP visual and semantic match.",
      found_location: "Campus Bus Stop B",
      found_location_category: "bus",
      found_reported_at: "2026-12-27T09:20:00Z",
      match_status: "suggested" as const,
      found_item_status: "active" as const,
      owner_contacted: true,
      message_count: 2,
      unread_count: 1,
      verification_completed: false,
      is_returned: false,
      created_at: "2026-12-27T09:25:00Z",
    },
    {
      match_id: 202,
      lost_item_id: 10,
      found_item_id: 502,
      found_item_name: "Black Travel Pouch",
      found_item_description: "Black zip pouch found outside library.",
      found_item_category: "bag",
      found_item_color: "black",
      has_found_image: true,
      found_item_image_url: "/api/v1/matching/inbox/10/matches/202/found-image",
      finder_display_name: "Kiran Finder",
      overall_score: 0.61,
      priority_level: "medium",
      priority_label: "Medium Match",
      explanation: "Category and color match.",
      found_location: "Central Library",
      found_location_category: "college",
      found_reported_at: "2026-12-27T10:00:00Z",
      match_status: "suggested" as const,
      found_item_status: "active" as const,
      owner_contacted: false,
      message_count: 0,
      unread_count: 0,
      verification_completed: false,
      is_returned: false,
      created_at: "2026-12-27T10:05:00Z",
    },
  ],
  meta: { page: 1, page_size: 10, total_items: 2, total_pages: 2 },
  score_disclaimer:
    "AI match scores measure similarity only and are never proof of legal ownership.",
};

describe("Lost Item Match Inbox — Multiple Finder Management", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders My Lost Items & Potential Finders on DashboardPage with grouped counts and link", async () => {
    vi.mocked(matchService.getLostItemsInbox).mockResolvedValue({
      items: [BAG_OVERVIEW, PHONE_OVERVIEW],
    });

    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <AuthProvider>
          <Routes>
            <Route path="/dashboard" element={<DashboardPage />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText(/My Lost Items & Potential Finders/i)).toBeInTheDocument();
    expect(screen.getAllByText(/My Lost Bag/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/2 Potential Finders/i)).toBeInTheDocument();
    expect(screen.getByText(/My Lost Phone/i)).toBeInTheDocument();
    expect(screen.getByText(/1 Potential Finder/i)).toBeInTheDocument();

    const inboxLinks = screen.getAllByRole("link", { name: /Open Match Inbox/i });
    expect(inboxLinks[0]).toHaveAttribute("href", "/inbox/10");
  });

  it("renders grouped inbox candidates, priority badges, chat links, filters, sorting, and live SSE refresh", async () => {
    const user = userEvent.setup();
    const subscriberCbs: Array<(ev: RealtimeEvent) => void> = [];
    const origSubscribe = realtimeService.subscribe.bind(realtimeService);
    vi.spyOn(realtimeService, "subscribe").mockImplementation((cb) => {
      subscriberCbs.push(cb);
      return origSubscribe(cb);
    });
    vi.mocked(matchService.getLostItemsInbox).mockResolvedValue({
      items: [BAG_OVERVIEW, PHONE_OVERVIEW],
    });
    vi.mocked(matchService.getLostItemMatchInbox).mockResolvedValue(BAG_DETAIL);

    render(
      <MemoryRouter initialEntries={["/inbox/10"]}>
        <Routes>
          <Route path="/inbox" element={<LostItemInboxPage />} />
          <Route path="/inbox/:lostItemId" element={<LostItemInboxPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(
      await screen.findByText(/Lost Item Match Inbox — Multiple Finder Management/i)
    ).toBeInTheDocument();
    expect(await screen.findByText("Dark Backpack near Gate")).toBeInTheDocument();
    expect(screen.getByText("Black Travel Pouch")).toBeInTheDocument();
    expect(screen.getByText("High Match")).toBeInTheDocument();
    expect(screen.getByText("Medium Match")).toBeInTheDocument();
    expect(screen.getByText(/Priya Demo/)).toBeInTheDocument();
    expect(screen.getAllByText(/89%/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(/never proof of legal ownership/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("1 unread")).toBeInTheDocument();

    const chatLinks = screen.getAllByRole("link", { name: /Open Private Chat/i });
    expect(chatLinks[0]).toHaveAttribute("href", "/matches/201/chat");
    expect(chatLinks[1]).toHaveAttribute("href", "/matches/202/chat");

    // Verify scoped image endpoint used for candidate thumbnails
    expect(itemService.fetchAuthorizedImageBlobUrl).toHaveBeenCalledWith(
      "/api/v1/matching/inbox/10/matches/201/found-image"
    );

    // Filter change triggers API query
    await user.selectOptions(screen.getByLabelText("Filter candidate matches"), "uncontacted");
    await waitFor(() => {
      expect(matchService.getLostItemMatchInbox).toHaveBeenCalledWith(
        10,
        expect.objectContaining({ filter_by: "uncontacted" })
      );
    });

    // Sort change triggers API query
    await user.selectOptions(screen.getByLabelText("Sort candidate matches"), "recent_found");
    await waitFor(() => {
      expect(matchService.getLostItemMatchInbox).toHaveBeenCalledWith(
        10,
        expect.objectContaining({ sort_by: "recent_found" })
      );
    });

    // Pagination Next triggers page 2 query
    await user.click(screen.getByRole("button", { name: /Next/i }));
    await waitFor(() => {
      expect(matchService.getLostItemMatchInbox).toHaveBeenCalledWith(
        10,
        expect.objectContaining({ page: 2 })
      );
    });

    // Live SSE chat_updated triggers silent refresh
    const callsBeforeSse = vi.mocked(matchService.getLostItemMatchInbox).mock.calls.length;
    await act(async () => {
      subscriberCbs.forEach((cb) =>
        cb({ type: "chat_updated", event_id: "evt-chat-1", match_id: 201 })
      );
    });
    await waitFor(() => {
      expect(vi.mocked(matchService.getLostItemMatchInbox).mock.calls.length).toBeGreaterThan(
        callsBeforeSse
      );
    });

    void notificationService;
  });
});
