import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../context/AuthContext";
import { AppLayout } from "../components/layout/AppLayout";
import { MatchDetailsPage } from "../pages/MatchDetailsPage";
import { NotificationsPage } from "../pages/NotificationsPage";
import { RecoveryPointsPage } from "../pages/RecoveryPointsPage";
import { authService } from "../services/authService";
import { itemService } from "../services/itemService";
import { matchService } from "../services/matchService";
import { notificationService } from "../services/notificationService";
import { recoveryPointService } from "../services/recoveryPointService";
import { realtimeService } from "../services/realtimeService";
import { tokenStorage } from "../utils/storage";

vi.mock("../services/authService", () => ({
  authService: {
    getHealth: vi.fn().mockResolvedValue(null),
    getStoredToken: vi.fn(),
    me: vi.fn(),
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
  },
}));

vi.mock("../services/itemService", () => ({
  itemService: {
    getItem: vi.fn().mockRejectedValue(new Error("none")),
    fetchItemImageBlobUrl: vi.fn().mockRejectedValue(new Error("no img")),
    fetchAuthorizedImageBlobUrl: vi.fn().mockRejectedValue(new Error("no img")),
  },
}));

vi.mock("../services/matchService", () => ({
  matchService: {
    getMatchDetail: vi.fn(),
    getMyMatches: vi.fn().mockResolvedValue({ lost_matches: [], found_matches: [] }),
  },
}));

vi.mock("../services/recoveryPointService", () => ({
  recoveryPointService: {
    list: vi.fn().mockResolvedValue([]),
    listHandoverContexts: vi.fn(),
    getMatchHandover: vi.fn(),
    selectHandoverPoint: vi.fn(),
    updateSchedule: vi.fn(),
    confirmHandover: vi.fn(),
    generateQr: vi.fn(),
  },
}));

vi.mock("../services/notificationService", () => ({
  notificationService: {
    list: vi.fn().mockResolvedValue({ items: [], unread_count: 0 }),
    unreadCount: vi.fn().mockResolvedValue({ unread_count: 0 }),
    markRead: vi.fn(),
    markAllRead: vi.fn(),
  },
}));

function makeSseResponse(chunks: string[]) {
  const encoder = new TextEncoder();
  let idx = 0;
  let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controllerRef = controller;
      const pushNext = () => {
        if (idx < chunks.length) {
          controller.enqueue(encoder.encode(chunks[idx]));
          idx += 1;
        }
      };
      pushNext();
    },
  });
  return {
    ok: true,
    status: 200,
    body: stream,
    pushChunk(chunk: string) {
      controllerRef?.enqueue(encoder.encode(chunk));
    },
    close() {
      try {
        controllerRef?.close();
      } catch {
        // already closed
      }
    },
  };
}

describe("Real-Time Handover & Notification Synchronization", () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    realtimeService.resetForTests();
    tokenStorage.setToken("valid-demo-token");
    vi.mocked(authService.me).mockResolvedValue({
      id: 10,
      full_name: "Rahul Owner",
      email: "rahul@example.com",
      role: "user",
      is_active: true,
      created_at: "2026-12-27T08:00:00Z",
      updated_at: "2026-12-27T08:00:00Z",
    });
  });

  afterEach(() => {
    cleanup();
    realtimeService.resetForTests();
    globalThis.fetch = origFetch;
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
  });

  it("updates RecoveryPointsPage automatically via SSE when counterparty accepts proposed handover location without page refresh", async () => {
    const pendingCtx = {
      match_id: 201,
      lost_item_id: 11,
      lost_item_name: "Black Bag",
      found_item_id: 12,
      found_item_name: "Found Bag",
      match_status: "suggested",
      overall_score: 0.84,
      user_role: "owner",
      lost_location: { location_name: "Campus Gate", is_approximate: false },
      found_location: { location_name: "Bus Stand", is_approximate: true },
      selected_recovery_point: null,
      handover_location_source: "participant_proposed" as const,
      custom_handover_proposal: {
        place_name: "Central Bus Shelter",
        address: "Main Concourse",
        landmark: "Beside Gate 1",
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
    };

    const confirmedCtx = {
      ...pendingCtx,
      custom_handover_proposal: {
        ...pendingCtx.custom_handover_proposal,
        status: "accepted" as const,
      },
      finder_agreed: true,
      mutually_agreed: true,
      handover_status: "ready_for_handover",
    };

    vi.mocked(recoveryPointService.listHandoverContexts)
      .mockResolvedValueOnce([pendingCtx])
      .mockResolvedValueOnce([confirmedCtx]);

    const sseMock = makeSseResponse([
      'id: conn_1\nevent: connected\ndata: {"type":"connected","event_id":"conn_1"}\n\n',
    ]);
    globalThis.fetch = vi.fn().mockResolvedValue(sseMock) as unknown as typeof fetch;

    render(
      <MemoryRouter initialEntries={["/recovery-points?matchId=201"]}>
        <AuthProvider>
          <RecoveryPointsPage />
        </AuthProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Pending/i).length).toBeGreaterThanOrEqual(1);
      expect(
        screen.getByText(/Proposed by you — awaiting counterparty confirmation/i)
      ).toBeInTheDocument();
    });

    // Simulate backend pushing handover_updated SSE event (e.g. Finder accepted)
    sseMock.pushChunk(
      'id: evt_agree_1\nevent: handover_updated\ndata: {"type":"handover_updated","event_id":"evt_agree_1","match_id":201,"action":"participant_location_accepted"}\n\n'
    );

    // Duplicate delivery of the exact same event_id must NOT fire duplicate API fetches
    sseMock.pushChunk(
      'id: evt_agree_1\nevent: handover_updated\ndata: {"type":"handover_updated","event_id":"evt_agree_1","match_id":201,"action":"participant_location_accepted"}\n\n'
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Accepted/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/Handover Location Confirmed/i).length).toBeGreaterThanOrEqual(
        1
      );
    });
    expect(recoveryPointService.listHandoverContexts).toHaveBeenCalledTimes(2);
    sseMock.close();
  });

  it("updates MatchDetailsPage automatically via SSE from Finder perspective and ignores client payload claims by fetching backend truth", async () => {
    const baseMatch = {
      match_id: 202,
      lost_item_id: 21,
      found_item_id: 22,
      viewer_role: "finder" as const,
      overall_score: 0.86,
      evidence_coverage: 0.85,
      signals: {
        image: 0.88,
        semantic: 0.85,
        attributes: 0.9,
        journey: null,
        location_time: 0.8,
      },
      missing_signals: [],
      conflicting_attributes: [],
      candidate_tier: "strong_candidate",
      explanation: "Strong visual match.",
      status: "suggested" as const,
      created_at: "2026-12-27T09:00:00Z",
    };

    const proposedHandover = {
      match_id: 202,
      lost_item_id: 21,
      lost_item_name: "Wallet",
      found_item_id: 22,
      found_item_name: "Black Wallet",
      match_status: "suggested",
      overall_score: 0.86,
      user_role: "finder",
      lost_location: { location_name: "Gate A", is_approximate: true },
      found_location: { location_name: "Gate B", is_approximate: false },
      selected_recovery_point: null,
      handover_location_source: "participant_proposed" as const,
      custom_handover_proposal: {
        place_name: "North Security Gate",
        address: "North Gate",
        landmark: "Main Lobby",
        latitude: 16.25,
        longitude: 80.56,
        status: "pending" as const,
        proposed_by_role: "finder" as const,
        is_participant_proposed: true,
      },
      proposed_by_role: "finder",
      owner_agreed: false,
      finder_agreed: true,
      mutually_agreed: false,
      handover_status: "proposed",
      owner_handover_confirmed: false,
      finder_handover_confirmed: false,
      handover_completed: false,
    };

    const agreedHandover = {
      ...proposedHandover,
      custom_handover_proposal: {
        ...proposedHandover.custom_handover_proposal,
        status: "accepted" as const,
      },
      owner_agreed: true,
      mutually_agreed: true,
      handover_status: "ready_for_handover",
    };

    vi.mocked(matchService.getMatchDetail).mockResolvedValue(baseMatch);
    vi.mocked(recoveryPointService.getMatchHandover)
      .mockResolvedValueOnce(proposedHandover)
      .mockResolvedValueOnce(agreedHandover);

    const sseMock = makeSseResponse([
      'id: conn_2\nevent: connected\ndata: {"type":"connected","event_id":"conn_2"}\n\n',
    ]);
    globalThis.fetch = vi.fn().mockResolvedValue(sseMock) as unknown as typeof fetch;

    render(
      <MemoryRouter initialEntries={["/matches/202"]}>
        <Routes>
          <Route path="/matches/:matchId" element={<MatchDetailsPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Participant-Proposed Location • Match #202 Only/i)).toBeInTheDocument();
      expect(
        screen.getByText(/Status: Pending — proposed by you, awaiting counterparty acceptance\./i)
      ).toBeInTheDocument();
    });

    sseMock.pushChunk(
      'id: evt_match_202\nevent: handover_updated\ndata: {"type":"handover_updated","event_id":"evt_match_202","match_id":202}\n\n'
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Handover Location Confirmed/i).length).toBeGreaterThanOrEqual(
        1
      );
    });
    expect(recoveryPointService.getMatchHandover).toHaveBeenCalledTimes(2);
    sseMock.close();
  });

  it("synchronizes NotificationsPage list and AppLayout unread badge on notifications_updated event", async () => {
    vi.mocked(notificationService.unreadCount)
      .mockResolvedValueOnce({ unread_count: 0 })
      .mockResolvedValueOnce({ unread_count: 1 });
    vi.mocked(notificationService.list)
      .mockResolvedValueOnce({ items: [], unread_count: 0 })
      .mockResolvedValueOnce({
        items: [
          {
            id: 501,
            user_id: 10,
            title: "Handover Location Confirmed",
            message: "Your item recovery handover location is confirmed.",
            notification_type: "handover_location_confirmed",
            related_match_id: 202,
            is_read: false,
            created_at: "2026-12-27T10:00:00Z",
          },
        ],
        unread_count: 1,
      });

    const sseMock = makeSseResponse([
      'id: conn_3\nevent: connected\ndata: {"type":"connected","event_id":"conn_3"}\n\n',
    ]);
    globalThis.fetch = vi.fn().mockResolvedValue(sseMock) as unknown as typeof fetch;

    render(
      <MemoryRouter initialEntries={["/notifications"]}>
        <AuthProvider>
          <Routes>
            <Route element={<AppLayout />}>
              <Route path="/notifications" element={<NotificationsPage />} />
            </Route>
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/No notifications yet/i)).toBeInTheDocument();
    });

    sseMock.pushChunk(
      'id: evt_notif_1\nevent: notifications_updated\ndata: {"type":"notifications_updated","event_id":"evt_notif_1","match_id":202}\n\n'
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Handover Location Confirmed" })
      ).toBeInTheDocument();
      expect(
        screen.getByText(/Your item recovery handover location is confirmed\./i)
      ).toBeInTheDocument();
      expect(screen.getByText(/1 unread/i)).toBeInTheDocument();
    });
    sseMock.close();
  });

  it("handles SSE network errors safely without UI crashes and pauses when tab becomes inactive", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("Network offline"));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    vi.mocked(notificationService.list).mockResolvedValue({ items: [], unread_count: 0 });

    render(
      <MemoryRouter initialEntries={["/notifications"]}>
        <NotificationsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/No notifications yet/i)).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Tab becomes inactive -> SSE stream disconnects & pauses
    Object.defineProperty(document, "visibilityState", {
      value: "hidden",
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(realtimeService.isStreamConnected()).toBe(false);

    // Tab becomes visible again -> reconnects & catches up notifications
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));

    await waitFor(() => {
      expect(vi.mocked(notificationService.list).mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });
});
