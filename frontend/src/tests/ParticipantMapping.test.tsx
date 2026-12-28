import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../context/AuthContext";
import { DashboardPage } from "../pages/DashboardPage";
import { MatchDetailsPage } from "../pages/MatchDetailsPage";
import { RecoveryPointsPage } from "../pages/RecoveryPointsPage";
import { itemService } from "../services/itemService";
import { matchService } from "../services/matchService";
import { recoveryPointService } from "../services/recoveryPointService";

vi.mock("../services/authService", () => ({
  authService: {
    getHealth: vi.fn().mockResolvedValue(null),
    getStoredToken: vi.fn().mockReturnValue("finder-token"),
    me: vi.fn().mockResolvedValue({
      id: 10,
      full_name: "prasnna",
      email: "finder@example.com",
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
      items: [],
      meta: { page: 1, page_size: 10, total_items: 0, total_pages: 1 },
    }),
    getItem: vi.fn().mockResolvedValue({
      id: 13,
      owner_id: 10,
      report_type: "found",
      item_name: "bag",
      category: "bag",
      description: "bag found at vijawada bus stand",
      color: "black",
      identifying_features: {},
      has_image: false,
      image_url: null,
      location: "vijawada bus stand",
      status: "active",
      reported_at: "2026-12-27T08:54:42Z",
      created_at: "2026-12-27T08:54:42Z",
    }),
    fetchItemImageBlobUrl: vi.fn().mockRejectedValue(new Error("no img")),
    fetchAuthorizedImageBlobUrl: vi.fn().mockRejectedValue(new Error("no img")),
  },
}));

vi.mock("../services/matchService", () => ({
  matchService: {
    getMyMatches: vi.fn(),
    getLostItemsInbox: vi.fn().mockResolvedValue({ items: [] }),
    getMatchDetail: vi.fn(),
  },
}));

vi.mock("../services/notificationService", () => ({
  notificationService: {
    list: vi.fn().mockResolvedValue({ items: [], unread_count: 0 }),
    unreadCount: vi.fn().mockResolvedValue({ unread_count: 0 }),
  },
}));

vi.mock("../services/recoveryPointService", () => ({
  recoveryPointService: {
    list: vi.fn().mockResolvedValue([
      {
        id: 1,
        name: "Vignan Campus Security Gate (DEMO DATA)",
        location: "Vignan University Main Gate, Vadlamudi",
        landmark: "Main Gate Security Cabin",
        description: "Demo desk",
        latitude: 16.2334,
        longitude: 80.5509,
        is_synthetic_demo: true,
        is_active: true,
        created_at: "2026-12-27T08:00:00Z",
      },
    ]),
    listHandoverContexts: vi.fn(),
    getMatchHandover: vi.fn(),
    selectHandoverPoint: vi.fn(),
    updateSchedule: vi.fn(),
    confirmHandover: vi.fn(),
    generateQr: vi.fn(),
  },
}));

vi.mock("../services/chatService", () => ({
  chatService: {
    getUnreadCount: vi.fn().mockResolvedValue({ unread_count: 0, by_match: {} }),
  },
}));

const HARSHITHA_HANDOVER = {
  match_id: 20,
  lost_item_id: 12,
  lost_item_name: "Harshitha Lost Bag",
  found_item_id: 13,
  found_item_name: "bag",
  match_status: "verified" as const,
  overall_score: 0.7533,
  user_role: "finder" as const,
  lost_location: { location_name: "vignan university", is_approximate: true },
  found_location: { location_name: "vijawada bus stand", is_approximate: false },
  selected_recovery_point: null,
  owner_agreed: false,
  finder_agreed: false,
  mutually_agreed: false,
  owner_schedule_agreed: false,
  finder_schedule_agreed: false,
  schedule_confirmed: false,
  handover_status: "not_selected",
  owner_participant: {
    role: "owner" as const,
    role_label: "Item Owner",
    display_name: "Harshitha Amulothu",
    responsibility: "Receives item",
    point_agreed: false,
    handover_confirmed: false,
  },
  finder_participant: {
    role: "finder" as const,
    role_label: "Finder",
    display_name: "prasnna",
    responsibility: "Brings found item",
    point_agreed: false,
    handover_confirmed: false,
  },
  owner_handover_confirmed: false,
  finder_handover_confirmed: false,
  handover_completed: false,
};

const RAHUL_HANDOVER = {
  ...HARSHITHA_HANDOVER,
  match_id: 21,
  lost_item_id: 8,
  lost_item_name: "Black Laptop Backpack (DEMO DATA)",
  match_status: "suggested" as const,
  overall_score: 0.5511,
  owner_participant: {
    role: "owner" as const,
    role_label: "Item Owner",
    display_name: "Rahul Demo (DEMO DATA)",
    responsibility: "Receives item",
    point_agreed: false,
    handover_confirmed: false,
  },
};

describe("Lost Item Owner & Found Item Finder participant mapping", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("displays explicit Item Owner and Lost Report per match on Finder Dashboard", async () => {
    vi.mocked(matchService.getMyMatches).mockResolvedValue({
      lost_matches: [],
      found_matches: [
        {
          match_id: 20,
          found_item_id: 13,
          found_item_name: "bag",
          lost_item_id: 12,
          lost_item_name: "Harshitha Lost Bag",
          owner_display_name: "Harshitha Amulothu",
          lost_item_category: "bag",
          overall_score: 0.7533,
          status: "verified",
          created_at: "2026-12-27T08:54:42Z",
          message: "Owner ownership verification passed.",
        },
        {
          match_id: 21,
          found_item_id: 13,
          found_item_name: "bag",
          lost_item_id: 8,
          lost_item_name: "Black Laptop Backpack (DEMO DATA)",
          owner_display_name: "Rahul Demo (DEMO DATA)",
          lost_item_category: "bag",
          overall_score: 0.5511,
          status: "suggested",
          created_at: "2026-12-27T08:54:43Z",
          message: "A lost-item owner has been matched with your found report and notified.",
        },
      ],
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

    expect(await screen.findByText(/Harshitha Lost Bag/i)).toBeInTheDocument();
    expect(screen.getByText(/Harshitha Amulothu/)).toBeInTheDocument();
    expect(screen.getByText(/Black Laptop Backpack \(DEMO DATA\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Rahul Demo \(DEMO DATA\)/)).toBeInTheDocument();
  });

  it("displays exact Item Owner and Finder roles in MatchDetailsPage and RecoveryPointsPage", async () => {
    vi.mocked(matchService.getMatchDetail).mockResolvedValue({
      match_id: 20,
      lost_item_id: 12,
      found_item_id: 13,
      viewer_role: "finder",
      overall_score: 0.7533,
      evidence_coverage: 0.85,
      signals: {
        image: 0.85,
        semantic: 0.73,
        attributes: null,
        journey: null,
        location_time: null,
      },
      missing_signals: [],
      conflicting_attributes: [],
      candidate_tier: "strong_candidate",
      explanation: "Verified bag match.",
      status: "verified",
      created_at: "2026-12-27T08:54:42Z",
    });
    vi.mocked(recoveryPointService.getMatchHandover).mockResolvedValue(HARSHITHA_HANDOVER);

    render(
      <MemoryRouter initialEntries={["/matches/20"]}>
        <AuthProvider>
          <Routes>
            <Route path="/matches/:matchId" element={<MatchDetailsPage />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText(/Match #20: Lost #12 vs Found #13/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Harshitha Amulothu/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(/prasnna/).length).toBeGreaterThanOrEqual(2);

    cleanup();

    // RecoveryPointsPage selects verified Match #20 before suggested Match #21 and shows Owner/Finder clearly
    vi.mocked(recoveryPointService.listHandoverContexts).mockResolvedValue([
      RAHUL_HANDOVER,
      HARSHITHA_HANDOVER,
    ]);

    render(
      <MemoryRouter initialEntries={["/recovery-points"]}>
        <AuthProvider>
          <Routes>
            <Route path="/recovery-points" element={<RecoveryPointsPage />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    const select = (await screen.findByLabelText("Select match for handover")) as HTMLSelectElement;
    expect(select.value).toBe("20");
    expect(select.options[0].text).toContain("Owner: Rahul Demo (DEMO DATA)");
    expect(select.options[1].text).toContain("Owner: Harshitha Amulothu");
    expect(screen.getAllByText("Harshitha Amulothu").length).toBeGreaterThanOrEqual(1);
    void itemService;
  });
});
