import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { DashboardPage } from "../pages/DashboardPage";
import { LostItemInboxPage } from "../pages/LostItemInboxPage";
import { MatchDetailsPage } from "../pages/MatchDetailsPage";
import { SearchItemsPage } from "../pages/SearchItemsPage";
import { VerificationPage } from "../pages/VerificationPage";
import { NotificationsPage } from "../pages/NotificationsPage";
import { AdminDashboardPage } from "../pages/AdminDashboardPage";
import { AuthProvider } from "../context/AuthContext";
import { adminService } from "../services/adminService";
import { authService } from "../services/authService";
import { itemService } from "../services/itemService";
import { matchService } from "../services/matchService";
import { recoveryPointService } from "../services/recoveryPointService";
import { verificationService } from "../services/verificationService";
import { notificationService } from "../services/notificationService";

vi.mock("../services/authService", () => ({
  authService: {
    getHealth: vi.fn().mockResolvedValue(null),
    getStoredToken: vi.fn().mockReturnValue(null),
    me: vi.fn(),
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
  },
}));

vi.mock("../services/itemService", () => ({
  itemService: {
    listMyItems: vi.fn(),
    getItem: vi.fn(),
    fetchItemImageBlobUrl: vi.fn().mockRejectedValue(new Error("no image")),
    fetchAuthorizedImageBlobUrl: vi.fn().mockResolvedValue("blob:http://localhost/item-img"),
  },
}));

vi.mock("../services/matchService", () => ({
  matchService: {
    searchMatches: vi.fn(),
    expandSearch: vi.fn(),
    getMatchDetail: vi.fn(),
    getMyMatches: vi.fn().mockResolvedValue({ lost_matches: [], found_matches: [] }),
    getLostItemsInbox: vi.fn().mockResolvedValue({ items: [] }),
    getLostItemMatchInbox: vi.fn(),
  },
}));

vi.mock("../services/recoveryPointService", () => ({
  recoveryPointService: {
    list: vi.fn().mockResolvedValue([]),
    getMatchHandover: vi.fn().mockRejectedValue(new Error("none")),
    selectHandoverPoint: vi.fn(),
    proposeLocation: vi.fn(),
    respondLocationProposal: vi.fn(),
    confirmHandover: vi.fn(),
    updateSchedule: vi.fn(),
  },
}));

vi.mock("../services/verificationService", () => ({
  verificationService: {
    getContext: vi.fn(),
    setupChallengeAndStart: vi.fn(),
    getStatus: vi.fn(),
    startVerification: vi.fn(),
    submitAnswers: vi.fn(),
    recoverLockedSession: vi.fn(),
  },
}));

vi.mock("../services/adminService", () => ({
  adminService: {
    getDashboard: vi.fn(),
    listItems: vi.fn(),
    listUsers: vi.fn(),
    updateItemStatus: vi.fn(),
    listLockedVerifications: vi.fn(),
    reviewLockedVerification: vi.fn(),
  },
}));

vi.mock("../services/notificationService", () => ({
  notificationService: {
    list: vi.fn(),
    markRead: vi.fn(),
    markAllRead: vi.fn(),
    unreadCount: vi.fn(),
  },
}));

describe("AI Matching, Verification, and Notifications Pages", () => {
  it("renders real match cards with unavailable signal handling and 503 error state", async () => {
    const user = userEvent.setup();
    vi.mocked(itemService.listMyItems).mockResolvedValueOnce({
      items: [
        {
          id: 10,
          owner_id: 1,
          report_type: "lost",
          item_name: "Black Laptop Bag",
          category: "bag",
          description: "Black laptop bag with red keychain",
          color: "black",
          identifying_features: {},
          has_image: false,
          has_private_verification: true,
          location: "College Bus Stop A",
          reported_at: "2026-10-15T09:00:00Z",
          status: "active",
          created_at: "2026-10-15T09:00:00Z",
          updated_at: "2026-10-15T09:00:00Z",
        },
      ],
      meta: { page: 1, page_size: 50, total_items: 1, total_pages: 1 },
    });

    vi.mocked(matchService.searchMatches).mockResolvedValueOnce({
      lost_item_id: 10,
      matches: [
        {
          match_id: 55,
          lost_item_id: 10,
          found_item_id: 21,
          overall_score: 0.84,
          evidence_coverage: 0.85,
          signals: {
            image: 0.88,
            semantic: 0.82,
            attributes: 0.9,
            journey: null,
            location_time: 0.85,
          },
          missing_signals: ["journey_compatibility"],
          conflicting_attributes: [],
          candidate_tier: "strong_candidate",
          explanation: "Strong visual and semantic alignment near Bus Stop B.",
          status: "suggested",
          created_at: "2026-10-15T09:40:00Z",
        },
      ],
      warnings: [],
      message: "Evaluated 1 report.",
      ownership_note: "Match score ranks candidate similarity only and never proves ownership.",
    });

    render(
      <MemoryRouter>
        <SearchItemsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Run AI Matching Search/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /Run AI Matching Search/i }));

    await waitFor(() => {
      expect(screen.getByText(/Match #55/i)).toBeInTheDocument();
      expect(screen.getByText("84%")).toBeInTheDocument();
      expect(screen.getByText("Not available")).toBeInTheDocument();
      expect(screen.getByText(/Strong visual and semantic alignment/i)).toBeInTheDocument();
    });
  });

  it("displays clear 503 model-unavailable error without fake scores", async () => {
    const user = userEvent.setup();
    vi.mocked(itemService.listMyItems).mockResolvedValueOnce({
      items: [
        {
          id: 10,
          owner_id: 1,
          report_type: "lost",
          item_name: "Black Laptop Bag",
          category: "bag",
          description: "Black laptop bag with red keychain",
          color: "black",
          identifying_features: {},
          has_image: false,
          has_private_verification: false,
          location: "College Bus Stop A",
          reported_at: "2026-10-15T09:00:00Z",
          status: "active",
          created_at: "2026-10-15T09:00:00Z",
          updated_at: "2026-10-15T09:00:00Z",
        },
      ],
      meta: { page: 1, page_size: 50, total_items: 1, total_pages: 1 },
    });

    vi.mocked(matchService.searchMatches).mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 503,
        data: {
          error: {
            code: "AI_MODEL_UNAVAILABLE",
            message: "Required AI model is not available locally.",
          },
        },
      },
    });

    render(
      <MemoryRouter>
        <SearchItemsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Run AI Matching Search/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /Run AI Matching Search/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/AI Models Unavailable \(503\)/i);
    });
  });

  it("auto-starts configured challenge, validates answer, and displays disclaimer", async () => {
    const user = userEvent.setup();
    vi.mocked(verificationService.getContext).mockResolvedValueOnce({
      match_id: 55,
      lost_item_id: 10,
      found_item_id: 21,
      is_owner: true,
      is_finder: false,
      has_challenge_configured: true,
      configured_question: "What distinctive accessory is attached?",
      verification_status: "not_started",
      session: null,
      disclaimer:
        "Question-based verification reduces false claims but is not absolute proof of legal ownership.",
    });

    vi.mocked(verificationService.startVerification).mockResolvedValueOnce({
      id: 7,
      match_id: 55,
      owner_id: 1,
      session_id: "ver_abc123",
      status: "pending",
      questions: [
        { question_id: "pf1", question_text: "What distinctive accessory is attached?" },
      ],
      attempts: 0,
      can_retry: true,
      expires_at: "2026-10-15T10:30:00Z",
      disclaimer:
        "Question-based verification reduces false claims but is not absolute proof of legal ownership.",
      message: "Pending",
    });

    vi.mocked(verificationService.submitAnswers)
      .mockResolvedValueOnce({
        id: 7,
        match_id: 55,
        owner_id: 1,
        session_id: "ver_abc123",
        status: "failed",
        questions: [
          { question_id: "pf1", question_text: "What distinctive accessory is attached?" },
        ],
        attempts: 1,
        can_retry: true,
        expires_at: "2026-10-15T10:30:00Z",
        disclaimer:
          "Question-based verification reduces false claims but is not absolute proof of legal ownership.",
        message: "The submitted answer did not match our saved verification record. Please try again.",
      })
      .mockResolvedValueOnce({
        id: 7,
        match_id: 55,
        owner_id: 1,
        session_id: "ver_abc123",
        status: "verified",
        questions: [
          { question_id: "pf1", question_text: "What distinctive accessory is attached?" },
        ],
        attempts: 2,
        can_retry: false,
        expires_at: "2026-10-15T10:30:00Z",
        verified_at: "2026-10-15T09:50:00Z",
        disclaimer:
          "Question-based verification reduces false claims but is not absolute proof of legal ownership.",
        message: "All verification questions matched.",
      });

    render(
      <MemoryRouter initialEntries={["/verification/55"]}>
        <Routes>
          <Route path="/verification/:matchId" element={<VerificationPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(verificationService.startVerification).toHaveBeenCalledWith(55, {});
      expect(screen.getByLabelText(/What distinctive accessory is attached/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Remaining attempts/i)).not.toBeInTheDocument();
    expect(screen.getByText(/not absolute legal proof of ownership/i)).toBeInTheDocument();

    // Incorrect answer allows retrying without locking
    await user.type(
      screen.getByLabelText(/What distinctive accessory is attached/i),
      "Blue keychain"
    );
    await user.click(screen.getByRole("button", { name: /^Verify$/i }));

    await waitFor(() => {
      expect(screen.getByText(/did not match our saved verification record/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Try Again/i })).toBeInTheDocument();
    });
    expect(screen.queryByText(/Verification Locked/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Try Again/i }));
    await user.type(
      screen.getByLabelText(/What distinctive accessory is attached/i),
      "Red keychain"
    );
    await user.click(screen.getByRole("button", { name: /^Verify$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Verification Successful/i)).toBeInTheDocument();
    });
  });

  it("guides unconfigured owner through Set Up Private Verification with Confirm Answer and hides private questions from finder", async () => {
    const user = userEvent.setup();
    vi.mocked(verificationService.getContext).mockResolvedValueOnce({
      match_id: 66,
      lost_item_id: 12,
      found_item_id: 13,
      is_owner: true,
      is_finder: false,
      has_challenge_configured: false,
      verification_status: "not_configured",
      session: null,
      disclaimer:
        "Question-based verification reduces false claims but is not absolute proof of legal ownership.",
    });

    vi.mocked(verificationService.setupChallengeAndStart).mockResolvedValueOnce({
      id: 12,
      match_id: 66,
      owner_id: 1,
      session_id: "ver_setup_1",
      status: "pending",
      questions: [
        {
          question_id: "pf_primary",
          question_text: "What sticker is inside the front pocket?",
        },
      ],
      attempts: 0,
      max_attempts: 3,
      attempts_remaining: 3,
      expires_at: "2026-12-27T16:30:00Z",
      disclaimer:
        "Question-based verification reduces false claims but is not absolute proof of legal ownership.",
      message: "Pending",
    });

    render(
      <MemoryRouter initialEntries={["/verification/66"]}>
        <Routes>
          <Route path="/verification/:matchId" element={<VerificationPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Set Up Private Verification/i)).toBeInTheDocument();
      expect(screen.getByText("Not Configured")).toBeInTheDocument();
    });

    await user.type(
      screen.getByLabelText(/Private question/i),
      "What sticker is inside the front pocket?"
    );
    await user.type(screen.getByLabelText(/^Private answer \*/i), "Blue Star");
    await user.type(screen.getByLabelText(/Confirm Answer \*/i), "Wrong Confirm");
    await user.click(screen.getByRole("button", { name: /Save and Start Verification/i }));

    expect(
      screen.getByText(/Private answer and Confirm Answer must match/i)
    ).toBeInTheDocument();
    expect(verificationService.setupChallengeAndStart).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText(/Confirm Answer \*/i));
    await user.type(screen.getByLabelText(/Confirm Answer \*/i), "Blue Star");
    await user.click(screen.getByRole("button", { name: /Save and Start Verification/i }));

    await waitFor(() => {
      expect(verificationService.setupChallengeAndStart).toHaveBeenCalledWith(66, {
        question: "What sticker is inside the front pocket?",
        answer: "Blue Star",
        confirm_answer: "Blue Star",
      });
      expect(
        screen.getByLabelText(/What sticker is inside the front pocket\?/i)
      ).toBeInTheDocument();
      expect(screen.queryByDisplayValue("Blue Star")).not.toBeInTheDocument();
    });

    cleanup();

    // Finder view renders neutral status only
    vi.mocked(verificationService.getContext).mockResolvedValueOnce({
      match_id: 66,
      lost_item_id: 12,
      found_item_id: 13,
      is_owner: false,
      is_finder: true,
      has_challenge_configured: false,
      verification_status: "pending",
      finder_status_message: "Ownership verification pending.",
      session: null,
      disclaimer:
        "Question-based verification reduces false claims but is not absolute proof of legal ownership.",
    });

    render(
      <MemoryRouter initialEntries={["/verification/66"]}>
        <Routes>
          <Route path="/verification/:matchId" element={<VerificationPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Finder Status View/i)).toBeInTheDocument();
      expect(screen.getByText(/Ownership verification pending\./i)).toBeInTheDocument();
      expect(screen.queryByText(/What sticker is inside/i)).not.toBeInTheDocument();
    });
  });

  it("renders notifications and marks notification read", async () => {
    const user = userEvent.setup();
    vi.mocked(notificationService.list).mockResolvedValueOnce({
      items: [
        {
          id: 99,
          user_id: 1,
          title: "Potential Match Found",
          message: "Found report #21 matched your lost bag.",
          notification_type: "potential_match",
          related_item_id: 10,
          related_match_id: 55,
          is_read: false,
          created_at: "2026-10-15T09:41:00Z",
        },
      ],
      unread_count: 1,
    });

    vi.mocked(notificationService.markRead).mockResolvedValueOnce({
      id: 99,
      user_id: 1,
      title: "Potential Match Found",
      message: "Found report #21 matched your lost bag.",
      notification_type: "potential_match",
      related_item_id: 10,
      related_match_id: 55,
      is_read: true,
      created_at: "2026-10-15T09:41:00Z",
    });

    render(
      <MemoryRouter>
        <NotificationsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Potential Match Found")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /View Match Details/i })).toHaveAttribute(
        "href",
        "/matches/55"
      );
      expect(screen.getByRole("link", { name: /Verify Ownership/i })).toHaveAttribute(
        "href",
        "/verification/55"
      );
    });

    await user.click(screen.getByRole("button", { name: /Mark Read/i }));
    await waitFor(() => {
      expect(notificationService.markRead).toHaveBeenCalledWith(99);
    });
  });

  it("displays automatically detected matches on DashboardPage and SearchItemsPage", async () => {
    vi.mocked(itemService.listMyItems).mockResolvedValue({
      items: [
        {
          id: 1,
          owner_id: 1,
          report_type: "lost",
          item_name: "Black Water Bottle",
          category: "bottle",
          description: "Black Castrol water bottle",
          color: "black",
          identifying_features: {},
          has_image: true,
          has_private_verification: false,
          location: "Guntur Bus Stand",
          reported_at: "2026-12-25T09:00:00Z",
          status: "active",
          created_at: "2026-12-25T09:00:00Z",
          updated_at: "2026-12-25T09:00:00Z",
        },
      ],
      meta: { page: 1, page_size: 50, total_items: 1, total_pages: 1 },
    });

    vi.mocked(notificationService.list).mockResolvedValue({
      items: [],
      unread_count: 0,
    });

    vi.mocked(matchService.getMyMatches).mockResolvedValue({
      lost_matches: [
        {
          match_id: 77,
          lost_item_id: 1,
          found_item_id: 4,
          overall_score: 0.78,
          evidence_coverage: 0.7,
          signals: {
            image: 0.78,
            semantic: 0.73,
            attributes: 0.85,
            journey: null,
            location_time: null,
          },
          missing_signals: ["journey_compatibility", "location_time_compatibility"],
          conflicting_attributes: [],
          candidate_tier: "possible_candidate",
          explanation: "Strong visual alignment on bottle images.",
          found_item_preview: {
            id: 4,
            item_name: "Found Black Bottle",
            category: "bottle",
            color: "black",
            description: "Black water bottle found near bus stand.",
            location: "Vijayawada Bus Stand",
            location_category: "Bus",
            has_image: true,
          },
          status: "suggested",
          created_at: "2026-12-25T09:30:00Z",
        },
      ],
      found_matches: [],
    });

    render(
      <MemoryRouter>
        <AuthProvider>
          <DashboardPage />
        </AuthProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Detected Potential Matches/i)).toBeInTheDocument();
      expect(screen.getByText("Found Black Bottle")).toBeInTheDocument();
      expect(screen.getAllByText("78%").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByRole("link", { name: /Inspect Evidence/i })).toHaveAttribute(
        "href",
        "/matches/77"
      );
    });

    cleanup();

    render(
      <MemoryRouter>
        <SearchItemsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Match #77/i)).toBeInTheDocument();
      expect(screen.getByText(/Strong visual alignment on bottle images/i)).toBeInTheDocument();
    });
  });

  it("binds MatchDetailsPage photo strictly to match.lost_item_id and ignores stale route state", async () => {
    vi.mocked(itemService.fetchItemImageBlobUrl).mockImplementation(async (id, v) => {
      return `blob:mock/${id}/${v || "none"}`;
    });

    const staleBookItem = {
      id: 11,
      owner_id: 1,
      report_type: "lost" as const,
      item_name: "Physics Notebook",
      category: "documents",
      description: "Notebook with formulas",
      identifying_features: {},
      has_image: true,
      image_url: "/api/v1/items/11/image?v=book_v1",
      has_private_verification: false,
      reported_at: "2026-12-27T08:00:00Z",
      status: "active" as const,
      created_at: "2026-12-27T08:00:00Z",
      updated_at: "2026-12-27T08:00:00Z",
    };

    const bagMatch = {
      match_id: 20,
      lost_item_id: 12,
      found_item_id: 13,
      overall_score: 0.75,
      evidence_coverage: 0.85,
      signals: {
        image: 0.85,
        semantic: 0.73,
        attributes: 1.0,
        journey: null,
        location_time: null,
      },
      missing_signals: [],
      conflicting_attributes: [],
      candidate_tier: "strong_candidate",
      explanation: "Bag image and description aligned.",
      lost_item_preview: {
        id: 12,
        item_name: "Black Bag",
        category: "bag",
        color: "black",
        description: "Bag has been lost",
        has_image: true,
        image_url: "/api/v1/items/12/image?v=bag_v2",
      },
      found_item_preview: {
        id: 13,
        item_name: "Found Black Bag",
        category: "bag",
        color: "black",
        description: "bag found at Vijayawada bus stand",
        has_image: true,
      },
      status: "suggested" as const,
      created_at: "2026-12-27T08:54:00Z",
    };

    vi.mocked(matchService.getMatchDetail).mockResolvedValueOnce(bagMatch);
    vi.mocked(itemService.getItem).mockResolvedValueOnce({
      id: 12,
      owner_id: 1,
      report_type: "lost",
      item_name: "Black Bag",
      category: "bag",
      color: "black",
      description: "Bag has been lost",
      identifying_features: {},
      has_image: true,
      image_url: "/api/v1/items/12/image?v=bag_v2",
      has_private_verification: false,
      reported_at: "2026-12-27T08:50:00Z",
      status: "active",
      created_at: "2026-12-27T08:50:00Z",
      updated_at: "2026-12-27T08:50:00Z",
    });

    // Pass mismatched route state (lostItem id=11 book on /matches/20 whose lost_item_id is 12 bag)
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: "/matches/20",
            state: { match: bagMatch, lostItem: staleBookItem },
          },
        ]}
      >
        <Routes>
          <Route path="/matches/:matchId" element={<MatchDetailsPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Match #20: Lost #12 vs Found #13/i)).toBeInTheDocument();
      const img = screen.getByRole("img", { name: "Black Bag" });
      expect(img).toHaveAttribute("src", "blob:mock/12/bag_v2");
    });

    // Must never fetch or display the mismatched notebook (#11) photograph
    expect(itemService.fetchItemImageBlobUrl).not.toHaveBeenCalledWith(11, expect.anything());
    expect(screen.queryByRole("img", { name: "Physics Notebook" })).not.toBeInTheDocument();
  });

  it("allows admin to review locked verification sessions without secret answers and distinguishes manual review from cryptographic verification", async () => {
    cleanup();
    const user = userEvent.setup();
    vi.mocked(adminService.getDashboard).mockResolvedValueOnce({
      total_users: 4,
      lost_reports: 2,
      found_reports: 2,
      potential_matches: 1,
      verified_recoveries: 0,
      active_reports: 2,
      locked_verifications: 1,
      manual_review_decisions: 0,
    });
    vi.mocked(adminService.listItems).mockResolvedValueOnce({
      items: [],
      meta: { page: 1, page_size: 20, total_items: 0, total_pages: 1 },
    });
    vi.mocked(adminService.listUsers).mockResolvedValueOnce({
      items: [],
      meta: { page: 1, page_size: 20, total_items: 0, total_pages: 1 },
    });
    vi.mocked(adminService.listLockedVerifications).mockResolvedValueOnce({
      items: [
        {
          verification_id: 4,
          session_id: "ver_c1453ab79798",
          match_id: 20,
          match_status: "under_review",
          overall_score: 0.7533,
          verification_status: "locked",
          attempts: 3,
          max_attempts: 3,
          created_at: "2026-12-27T09:42:00Z",
          expires_at: "2026-12-27T10:12:00Z",
          lost_item_id: 12,
          lost_item_name: "Black Laptop Bag",
          lost_item_category: "bag",
          lost_item_color: "black",
          lost_item_location: "Bus Stop A",
          owner_id: 1,
          owner_name: "Harshitha",
          found_item_id: 13,
          found_item_name: "Found Black Bag",
          found_item_category: "bag",
          found_item_color: "black",
          found_item_location: "Vijayawada Bus Stand",
          finder_id: 10,
          finder_name: "Prasnna",
          is_cryptographically_verified: false,
          admin_review: null,
        },
      ],
      meta: { page: 1, page_size: 20, total_items: 1, total_pages: 1 },
    });
    vi.mocked(adminService.reviewLockedVerification).mockResolvedValueOnce({
      review_id: 9,
      verification_id: 4,
      match_id: 20,
      session_id: "ver_c1453ab79798",
      decision: "manual_approved",
      reason: "Confirmed student ID and physical bag contents at campus helpdesk.",
      previous_match_status: "under_review",
      new_match_status: "manual_approved",
      verification_status: "locked",
      is_cryptographically_verified: false,
      admin_id: 9,
      admin_name: "Demo Admin",
      reviewed_at: "2026-12-27T15:45:00Z",
      audit_logged: true,
      message:
        "Manual review 'manual_approved' recorded for locked session ver_c1453ab79798. Cryptographic verification history preserved (match is NOT marked cryptographically verified).",
    });

    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <Routes>
          <Route path="/admin" element={<AdminDashboardPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Locked Verification Sessions — Manual Admin Review/i)
      ).toBeInTheDocument();
      expect(screen.getAllByText("ver_c1453ab79798").length).toBeGreaterThan(0);
      expect(screen.getAllByText(/Not Cryptographically Verified/i).length).toBeGreaterThan(0);
    });

    await user.type(
      screen.getByLabelText(/Administrator Review Reason/i),
      "Confirmed student ID and physical bag contents at campus helpdesk."
    );
    await user.click(screen.getByRole("button", { name: /Record Review Decision/i }));

    await waitFor(() => {
      expect(adminService.reviewLockedVerification).toHaveBeenCalledWith(20, {
        decision: "manual_approved",
        reason: "Confirmed student ID and physical bag contents at campus helpdesk.",
      });
      expect(screen.getByText(/Recorded Manual Review Decision:/i)).toBeInTheDocument();
    });

    cleanup();

    // VerificationPage renders locked session + manual approval distinctly from cryptographic verification
    vi.mocked(verificationService.getContext).mockResolvedValueOnce({
      match_id: 20,
      lost_item_id: 12,
      found_item_id: 13,
      is_owner: true,
      is_finder: false,
      has_challenge_configured: false,
      verification_status: "locked",
      session: {
        id: 4,
        match_id: 20,
        owner_id: 1,
        session_id: "ver_c1453ab79798",
        status: "locked",
        questions: [],
        attempts: 3,
        max_attempts: 3,
        attempts_remaining: 0,
        expires_at: "2026-12-27T10:12:00Z",
        disclaimer:
          "Question-based verification reduces false claims but is not absolute proof of legal ownership.",
        message: "Locked",
      },
      admin_review: {
        id: 9,
        verification_id: 4,
        match_id: 20,
        decision: "manual_approved",
        reason: "Confirmed student ID and physical bag contents at campus helpdesk.",
        new_match_status: "manual_approved",
        reviewed_at: "2026-12-27T15:45:00Z",
        is_cryptographically_verified: false,
        disclaimer:
          "Manual administrator review approves or rejects supervised recovery coordination only; it does not mark the match as cryptographically verified.",
      },
      disclaimer:
        "Question-based verification reduces false claims but is not absolute proof of legal ownership.",
    });

    render(
      <MemoryRouter initialEntries={["/verification/20"]}>
        <Routes>
          <Route path="/verification/:matchId" element={<VerificationPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Previous Session History Preserved/i)
      ).toBeInTheDocument();
      expect(
        screen.getByText(/Manual Administrator Review Approved \(Not Cryptographically Verified\)/i)
      ).toBeInTheDocument();
      expect(
        screen.getByText(/Confirmed student ID and physical bag contents at campus helpdesk\./i)
      ).toBeInTheDocument();
    });

    cleanup();

    // Owner on legacy locked Match #20 without admin review sees safe recovery path
    vi.mocked(verificationService.getContext).mockResolvedValueOnce({
      match_id: 20,
      lost_item_id: 12,
      found_item_id: 13,
      is_owner: true,
      is_finder: false,
      has_challenge_configured: false,
      verification_status: "locked",
      is_legacy_locked: true,
      can_recover_locked_session: true,
      session: {
        id: 4,
        match_id: 20,
        owner_id: 1,
        session_id: "ver_c1453ab79798",
        status: "locked",
        questions: [],
        attempts: 3,
        can_retry: false,
        expires_at: "2026-12-27T10:12:00Z",
        disclaimer:
          "Question-based verification reduces false claims but is not absolute proof of legal ownership.",
        message: "Locked",
      },
      disclaimer:
        "Question-based verification reduces false claims but is not absolute proof of legal ownership.",
    });

    vi.mocked(verificationService.recoverLockedSession).mockResolvedValueOnce({
      id: 99,
      match_id: 20,
      owner_id: 1,
      session_id: "ver_fresh999",
      status: "pending",
      questions: [
        {
          question_id: "pf_primary",
          question_text: "What notebook colour is inside the inner sleeve?",
        },
      ],
      attempts: 0,
      can_retry: true,
      expires_at: "2026-12-27T17:00:00Z",
      disclaimer:
        "Question-based verification reduces false claims but is not absolute proof of legal ownership.",
      message: "Started fresh verification session while preserving locked session ver_c1453ab79798.",
    });

    render(
      <MemoryRouter initialEntries={["/verification/20"]}>
        <Routes>
          <Route path="/verification/:matchId" element={<VerificationPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Start Fresh Private Verification/i)).toBeInTheDocument();
    });

    await user.type(
      screen.getByLabelText(/Private question/i),
      "What notebook colour is inside the inner sleeve?"
    );
    await user.type(screen.getByLabelText(/^Private answer \*/i), "Yellow Cover");
    await user.type(screen.getByLabelText(/Confirm Answer \*/i), "Yellow Cover");
    await user.click(
      screen.getByRole("button", { name: /Save and Start Fresh Verification/i })
    );

    await waitFor(() => {
      expect(verificationService.recoverLockedSession).toHaveBeenCalledWith(20, {
        question: "What notebook colour is inside the inner sleeve?",
        answer: "Yellow Cover",
        confirm_answer: "Yellow Cover",
      });
      expect(
        screen.getByLabelText(/What notebook colour is inside the inner sleeve\?/i)
      ).toBeInTheDocument();
    });
  });

  it("renders confirmed handover location notifications with Google Maps link, roles, schedule status, and missing-coord fallback", async () => {
    vi.mocked(notificationService.list).mockResolvedValue({
      items: [
        {
          id: 201,
          user_id: 1,
          title: "Handover Location Confirmed (Match #88)",
          message:
            "Your item recovery handover location is confirmed. Please visit:\n\n📍 Vignan Main Gate Desk (DEMO DATA)\nAddress: Vignan University Gate 1, Vadlamudi\nLandmark: Beside Security Cabin\n\nOpen Google Maps to navigate to this location.",
          notification_type: "handover_location_confirmed",
          related_item_id: 12,
          related_match_id: 88,
          is_read: false,
          created_at: "2026-12-27T10:00:00Z",
          extra_data: {
            match_id: 88,
            item_id: 12,
            item_name: "Black Laptop Backpack",
            item_image_url: "/api/v1/items/12/image?v=1",
            has_item_image: true,
            recovery_point_id: 5,
            recovery_point_name: "Vignan Main Gate Desk (DEMO DATA)",
            address: "Vignan University Gate 1, Vadlamudi",
            landmark: "Beside Security Cabin",
            latitude: 16.2334,
            longitude: 80.5509,
            google_maps_url: "https://www.google.com/maps/dir/?api=1&destination=16.2334,80.5509",
            owner_name: "Rahul Demo",
            owner_role: "Item Owner",
            finder_name: "Priya Demo",
            finder_role: "Finder",
            recipient_role: "owner",
            handover_scheduled_at: null,
            schedule_confirmed: false,
            is_synthetic_demo: true,
          },
        },
        {
          id: 202,
          user_id: 2,
          title: "Handover Schedule Updated (Match #89)",
          message:
            "Your handover location is confirmed. Please bring the found item to:\n\n📍 North Annex Desk (DEMO DATA)\nAddress: North Wing\nLandmark: Main Lobby",
          notification_type: "handover_schedule_updated",
          related_item_id: 14,
          related_match_id: 89,
          is_read: true,
          created_at: "2026-12-27T11:00:00Z",
          extra_data: {
            match_id: 89,
            item_id: 14,
            item_name: "Silver Water Bottle",
            has_item_image: false,
            recovery_point_id: 6,
            recovery_point_name: "North Annex Desk (DEMO DATA)",
            address: "North Wing",
            landmark: "Main Lobby",
            latitude: null,
            longitude: null,
            google_maps_url: null,
            owner_name: "Arjun",
            owner_role: "Item Owner",
            finder_name: "Kavya",
            finder_role: "Finder",
            recipient_role: "finder",
            handover_scheduled_at: "2026-12-30T10:30:00Z",
            schedule_confirmed: true,
            is_synthetic_demo: true,
          },
        },
      ],
      unread_count: 1,
    });

    render(
      <MemoryRouter>
        <NotificationsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Handover Location Confirmed (Match #88)")).toBeInTheDocument();
      expect(screen.getByText(/^Match #88$/)).toBeInTheDocument();
      expect(screen.getByText(/Item:\s*Black Laptop Backpack/i)).toBeInTheDocument();
      expect(screen.getByAltText("Black Laptop Backpack")).toBeInTheDocument();
      expect(
        screen.getAllByText(/Vignan Main Gate Desk \(DEMO DATA\)/i).length
      ).toBeGreaterThanOrEqual(1);
      expect(
        screen.getAllByText(/Vignan University Gate 1, Vadlamudi/i).length
      ).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/Beside Security Cabin/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText(/16\.2334, 80\.5509/)).toBeInTheDocument();
      expect(screen.getByText(/Rahul Demo/)).toBeInTheDocument();
      expect(screen.getByText(/Priya Demo/)).toBeInTheDocument();
      expect(
        screen.getByText(/Handover schedule: Not mutually confirmed yet\./i)
      ).toBeInTheDocument();
    });

    const mapsLink = screen.getByRole("link", { name: /Open in Google Maps/i });
    expect(mapsLink).toHaveAttribute(
      "href",
      "https://www.google.com/maps/dir/?api=1&destination=16.2334,80.5509"
    );
    expect(screen.getByText(/Confirmed Handover Time:/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Google Maps navigation unavailable/i)
    ).toBeInTheDocument();
    const matchLinks = screen.getAllByRole("link", { name: /View Match Details/i });
    expect(matchLinks[0]).toHaveAttribute("href", "/matches/88");
    expect(matchLinks[1]).toHaveAttribute("href", "/matches/89");
  });

  it("allows authenticated Finder to inspect MatchDetailsPage with finder handover actions and owner photo privacy", async () => {
    cleanup();
    vi.mocked(matchService.getMatchDetail).mockReset();
    vi.mocked(itemService.getItem).mockReset();
    vi.mocked(recoveryPointService.getMatchHandover).mockReset();
    vi.mocked(matchService.getMatchDetail).mockResolvedValue({
      match_id: 95,
      lost_item_id: 31,
      found_item_id: 42,
      viewer_role: "finder",
      overall_score: 0.84,
      evidence_coverage: 0.85,
      signals: {
        image: 0.88,
        semantic: 0.81,
        attributes: 0.9,
        journey: null,
        location_time: 0.78,
      },
      missing_signals: ["journey_compatibility"],
      conflicting_attributes: [],
      candidate_tier: "strong_candidate",
      explanation: "Visual and semantic attributes match.",
      location_context: {
        lost_location: {
          location_name: "College Main Gate",
          approximate_latitude: 16.233,
          approximate_longitude: 80.551,
          is_approximate: true,
        },
        found_location: {
          location_name: "Bus Stop B",
          approximate_latitude: 16.2412,
          approximate_longitude: 80.5612,
          is_approximate: false,
        },
        location_relation: "nearby",
        time_relation: "compatible",
        evaluation_note: "Locations and times are compatible.",
      },
      lost_item_preview: {
        id: 31,
        item_name: "Black Laptop Bag",
        category: "bag",
        color: "black",
        description: "Black bag with red tag",
        has_image: true,
        image_url: null,
      },
      found_item_preview: {
        id: 42,
        item_name: "Dark Backpack",
        category: "bag",
        color: "black",
        description: "Dark backpack found near bus stop",
        has_image: true,
        image_url: "/api/v1/items/42/image?v=1",
      },
      status: "suggested",
      created_at: "2026-12-27T11:00:00Z",
    });

    vi.mocked(itemService.getItem).mockResolvedValue({
      id: 42,
      owner_id: 2,
      report_type: "found",
      item_name: "Dark Backpack",
      category: "bag",
      description: "Dark backpack found near bus stop",
      color: "black",
      identifying_features: {},
      has_image: true,
      has_private_verification: false,
      image_url: "/api/v1/items/42/image?v=1",
      location: "Bus Stop B",
      reported_at: "2026-12-27T10:30:00Z",
      status: "active",
      created_at: "2026-12-27T10:30:00Z",
      updated_at: "2026-12-27T10:30:00Z",
    });

    vi.mocked(recoveryPointService.getMatchHandover).mockResolvedValue({
      match_id: 95,
      lost_item_id: 31,
      lost_item_name: "Black Laptop Bag",
      found_item_id: 42,
      found_item_name: "Dark Backpack",
      match_status: "suggested",
      overall_score: 0.84,
      user_role: "finder",
      lost_location: {
        location_name: "College Main Gate",
        approximate_latitude: 16.233,
        approximate_longitude: 80.551,
        is_approximate: true,
      },
      found_location: {
        location_name: "Bus Stop B",
        approximate_latitude: 16.2412,
        approximate_longitude: 80.5612,
        is_approximate: false,
      },
      mutually_agreed: true,
      owner_agreed: true,
      finder_agreed: true,
      handover_status: "ready_for_handover",
      selected_recovery_point: {
        id: 7,
        name: "Central Desk (DEMO DATA)",
        location: "Main Gate Lobby",
        landmark: "Beside Security Cabin",
        latitude: 16.2334,
        longitude: 80.5509,
        is_active: true,
        is_synthetic_demo: true,
        created_at: "2026-12-27T09:00:00Z",
      },
      owner_handover_confirmed: false,
      finder_handover_confirmed: false,
      handover_completed: false,
      qr_scan_notice: "Public desk only.",
    });

    render(
      <MemoryRouter initialEntries={["/matches/95"]}>
        <Routes>
          <Route path="/matches/:matchId" element={<MatchDetailsPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Match #95: Lost #31 vs Found #42/i)).toBeInTheDocument();
      expect(screen.getByText(/Lost Report #31 Evidence/i)).toBeInTheDocument();
      expect(
        screen.getByText(/Owner Photo & Private Answers Protected by Backend Privacy Rules/i)
      ).toBeInTheDocument();
      expect(screen.getByText(/Your Found Item Photograph/i)).toBeInTheDocument();
      expect(screen.getByAltText("Dark Backpack")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /Coordinate Handover/i })).toHaveAttribute(
        "href",
        "/recovery-points?matchId=95"
      );
      expect(screen.getByRole("link", { name: /Verification Status/i })).toHaveAttribute(
        "href",
        "/verification/95"
      );
    });
  });

  it("allows Finder to accept Owner-proposed participant handover location directly from MatchDetailsPage", async () => {
    cleanup();
    const user = userEvent.setup();
    vi.mocked(matchService.getMatchDetail).mockReset();
    vi.mocked(itemService.getItem).mockReset();
    vi.mocked(itemService.getItem).mockRejectedValue(new Error("no item"));
    vi.mocked(recoveryPointService.getMatchHandover).mockReset();
    vi.mocked(recoveryPointService.respondLocationProposal).mockReset();

    vi.mocked(matchService.getMatchDetail).mockResolvedValue({
      match_id: 96,
      lost_item_id: 31,
      found_item_id: 42,
      viewer_role: "finder",
      overall_score: 0.84,
      evidence_coverage: 0.85,
      signals: {
        image: 0.88,
        semantic: 0.81,
        attributes: 0.9,
        journey: null,
        location_time: 0.78,
      },
      missing_signals: [],
      conflicting_attributes: [],
      candidate_tier: "strong_candidate",
      explanation: "Strong visual match.",
      status: "suggested",
      created_at: "2026-12-27T11:00:00Z",
    });

    const ownerProposed = {
      match_id: 96,
      lost_item_id: 31,
      lost_item_name: "Black Laptop Bag",
      found_item_id: 42,
      found_item_name: "Dark Backpack",
      match_status: "suggested",
      overall_score: 0.84,
      user_role: "finder",
      lost_location: {
        location_name: "College Gate",
        approximate_latitude: 16.233,
        approximate_longitude: 80.551,
        is_approximate: true,
      },
      found_location: {
        location_name: "Bus Stop B",
        approximate_latitude: 16.2412,
        approximate_longitude: 80.5612,
        is_approximate: false,
      },
      selected_recovery_point: null,
      handover_location_source: "participant_proposed" as const,
      custom_handover_proposal: {
        place_name: "Central Bus Shelter",
        address: "Main Gate Lobby",
        landmark: "Beside Security Cabin",
        latitude: 16.2334,
        longitude: 80.5509,
        status: "pending" as const,
        proposed_by_role: "owner" as const,
        is_participant_proposed: true,
      },
      proposed_by_role: "owner",
      owner_agreed: true,
      finder_agreed: false,
      mutually_agreed: false,
      handover_status: "proposed",
      owner_handover_confirmed: false,
      finder_handover_confirmed: false,
      handover_completed: false,
      qr_scan_notice: "Public desk only.",
    };

    vi.mocked(recoveryPointService.getMatchHandover).mockResolvedValue(ownerProposed);
    vi.mocked(recoveryPointService.respondLocationProposal).mockResolvedValue({
      ...ownerProposed,
      custom_handover_proposal: {
        ...ownerProposed.custom_handover_proposal,
        status: "accepted" as const,
      },
      finder_agreed: true,
      mutually_agreed: true,
      handover_status: "ready_for_handover",
    });

    render(
      <MemoryRouter initialEntries={["/matches/96"]}>
        <Routes>
          <Route path="/matches/:matchId" element={<MatchDetailsPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Central Bus Shelter/i).length).toBeGreaterThanOrEqual(1);
      expect(
        screen.getAllByText(/Landmark: Beside Security Cabin/i).length
      ).toBeGreaterThanOrEqual(1);
      expect(screen.getByText(/16\.2334, 80\.5509/)).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole("button", { name: /Accept Proposed Location/i })
    );

    await waitFor(() => {
      expect(recoveryPointService.respondLocationProposal).toHaveBeenCalledWith(
        96,
        "accept",
        undefined
      );
      expect(screen.getAllByText(/Handover Location Confirmed/i).length).toBeGreaterThanOrEqual(
        1
      );
    });
  });

  it("excludes incompatible category candidates (keys vs bag), keeps bag vs backpack visible, and shows clear empty state", async () => {
    const user = userEvent.setup();
    vi.mocked(itemService.listMyItems).mockResolvedValueOnce({
      items: [
        {
          id: 50,
          owner_id: 1,
          report_type: "lost",
          item_name: "Hostel Keys",
          category: "keys",
          description: "Silver key set",
          identifying_features: {},
          has_image: false,
          has_private_verification: false,
          reported_at: "2026-12-28T09:00:00Z",
          status: "active",
          created_at: "2026-12-28T09:00:00Z",
          updated_at: "2026-12-28T09:00:00Z",
        },
        {
          id: 51,
          owner_id: 1,
          report_type: "lost",
          item_name: "Black Laptop Bag",
          category: "bag",
          description: "Black laptop bag",
          identifying_features: {},
          has_image: false,
          has_private_verification: false,
          reported_at: "2026-12-28T09:00:00Z",
          status: "active",
          created_at: "2026-12-28T09:00:00Z",
          updated_at: "2026-12-28T09:00:00Z",
        },
      ],
      meta: { page: 1, page_size: 50, total_items: 2, total_pages: 1 },
    });

    vi.mocked(matchService.searchMatches).mockResolvedValueOnce({
      lost_item_id: 50,
      matches: [
        {
          match_id: 905,
          lost_item_id: 50,
          found_item_id: 3,
          overall_score: 0.35,
          evidence_coverage: 0.85,
          signals: { image: 0.3, semantic: 0.35, attributes: 0.2, journey: null, location_time: 0.8 },
          missing_signals: [],
          conflicting_attributes: ["category conflict: keys vs bag"],
          candidate_tier: "weak_candidate",
          explanation: "Incompatible bag entry that must never display.",
          found_item_preview: {
            id: 3,
            item_name: "Found Bag",
            category: "bag",
            description: "Black backpack",
            has_image: false,
          },
          status: "suggested",
          created_at: "2026-12-28T09:10:00Z",
        },
      ],
      warnings: [],
      message: "No compatible matches.",
      ownership_note: "Match score ranks similarity only.",
    });

    render(
      <MemoryRouter>
        <SearchItemsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Run AI Matching Search/i })).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /Run AI Matching Search/i }));

    await waitFor(() => {
      expect(screen.queryByText(/Found Bag/i)).not.toBeInTheDocument();
      expect(screen.getByText(/No compatible matching candidates/i)).toBeInTheDocument();
    });

    // Compatible alias (bag vs backpack) stays visible in LostItemInboxPage while keys vs bag stays hidden
    cleanup();
    vi.mocked(matchService.getLostItemsInbox).mockResolvedValueOnce({
      items: [
        {
          lost_item_id: 51,
          item_name: "Black Laptop Bag",
          category: "bag",
          item_status: "active",
          has_image: false,
          total_matches: 1,
          highest_score: 0.81,
          contacted_finders: 0,
          pending_conversations: 1,
          unread_messages: 0,
          high_matches: 1,
          medium_matches: 0,
          low_matches: 0,
          reported_at: "2026-12-28T09:00:00Z",
        },
      ],
    });
    vi.mocked(matchService.getLostItemMatchInbox).mockResolvedValueOnce({
      lost_item: {
        lost_item_id: 51,
        item_name: "Black Laptop Bag",
        category: "bag",
        item_status: "active",
        has_image: false,
        total_matches: 1,
        highest_score: 0.81,
        contacted_finders: 0,
        pending_conversations: 1,
        unread_messages: 0,
        high_matches: 1,
        medium_matches: 0,
        low_matches: 0,
        reported_at: "2026-12-28T09:00:00Z",
      },
      candidates: [
        {
          match_id: 906,
          lost_item_id: 51,
          found_item_id: 99,
          found_item_name: "Dark Backpack",
          found_item_description: "Dark backpack near gate",
          found_item_category: "backpack",
          has_found_image: false,
          finder_display_name: "Priya",
          overall_score: 0.81,
          priority_level: "high",
          priority_label: "High Match",
          explanation: "Compatible bag/backpack match.",
          found_reported_at: "2026-12-28T09:15:00Z",
          match_status: "suggested",
          found_item_status: "active",
          owner_contacted: false,
          message_count: 0,
          unread_count: 0,
          verification_completed: false,
          is_returned: false,
          created_at: "2026-12-28T09:15:00Z",
        },
      ],
      meta: { page: 1, page_size: 10, total_items: 1, total_pages: 1 },
      score_disclaimer: "Match score indicates similarity only.",
    });

    render(
      <MemoryRouter initialEntries={["/inbox/51"]}>
        <Routes>
          <Route path="/inbox/:lostItemId" element={<LostItemInboxPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Dark Backpack")).toBeInTheDocument();
    });
  });

  it("keeps semantically equivalent Purse (wallet) vs Handbag (bag) visible while filtering unrelated categories", async () => {
    const user = userEvent.setup();
    vi.mocked(itemService.listMyItems).mockResolvedValueOnce({
      items: [
        {
          id: 70,
          owner_id: 1,
          report_type: "lost",
          item_name: "Purse",
          category: "wallet",
          description: "Black leather purse",
          identifying_features: {},
          has_image: true,
          has_private_verification: false,
          reported_at: "2026-12-28T10:00:00Z",
          status: "active",
          created_at: "2026-12-28T10:00:00Z",
          updated_at: "2026-12-28T10:00:00Z",
        },
      ],
      meta: { page: 1, page_size: 50, total_items: 1, total_pages: 1 },
    });

    vi.mocked(matchService.searchMatches).mockResolvedValueOnce({
      lost_item_id: 70,
      matches: [
        {
          match_id: 950,
          lost_item_id: 70,
          found_item_id: 81,
          overall_score: 0.89,
          evidence_coverage: 0.7,
          signals: { image: 1.0, semantic: 0.84, attributes: 0.88, journey: null, location_time: null },
          missing_signals: ["journey", "location_time"],
          conflicting_attributes: [],
          candidate_tier: "strong_candidate",
          explanation: "Strong visual match between Purse and Handbag.",
          found_item_preview: {
            id: 81,
            item_name: "Handbag",
            category: "bag",
            description: "Found handbag at campus gate",
            has_image: true,
          },
          status: "suggested",
          created_at: "2026-12-28T10:15:00Z",
        },
        {
          match_id: 951,
          lost_item_id: 70,
          found_item_id: 82,
          overall_score: 0.4,
          evidence_coverage: 0.7,
          signals: { image: 0.9, semantic: 0.2, attributes: 0.0, journey: null, location_time: null },
          missing_signals: ["journey", "location_time"],
          conflicting_attributes: ["category conflict"],
          candidate_tier: "weak_candidate",
          explanation: "Incompatible backpack candidate.",
          found_item_preview: {
            id: 82,
            item_name: "Laptop Backpack",
            category: "bag",
            description: "Large laptop backpack",
            has_image: true,
          },
          status: "suggested",
          created_at: "2026-12-28T10:16:00Z",
        },
      ],
      warnings: [],
      message: "Matched 1 compatible item.",
      ownership_note: "Match score indicates similarity only.",
    });

    render(
      <MemoryRouter>
        <SearchItemsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Run AI Matching Search/i })).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /Run AI Matching Search/i }));

    await waitFor(() => {
      expect(screen.getAllByText(/Handbag/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.queryByText(/Laptop Backpack/i)).not.toBeInTheDocument();
    });
  });
});
