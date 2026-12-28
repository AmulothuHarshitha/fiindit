import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import L from "leaflet";
import { ReportLostPage } from "../pages/ReportLostPage";
import { ReportFoundPage } from "../pages/ReportFoundPage";
import { MatchDetailsPage } from "../pages/MatchDetailsPage";
import { ItemDetailsPage } from "../pages/ItemDetailsPage";
import { RecoveryPointsPage } from "../pages/RecoveryPointsPage";
import { RecoveryPointDetailPage } from "../pages/RecoveryPointDetailPage";
import { AuthProvider } from "../context/AuthContext";
import { itemService } from "../services/itemService";
import { matchService } from "../services/matchService";
import { recoveryPointService } from "../services/recoveryPointService";
import {
  buildRecoveryPointDestinationUrl,
  resolvePublicAppOrigin,
} from "../utils/qr";
import {
  clearRecoveryPointGeocodeCache,
  clearRouteCache,
  resolveRecoveryPointLocation,
} from "../utils/routing";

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
    createLost: vi.fn(),
    createFound: vi.fn(),
    getItem: vi.fn(),
    fetchItemImageBlobUrl: vi.fn().mockRejectedValue(new Error("no image")),
  },
}));

vi.mock("../services/matchService", () => ({
  matchService: {
    getMatchDetail: vi.fn(),
  },
}));

vi.mock("../services/recoveryPointService", () => ({
  recoveryPointService: {
    list: vi.fn().mockResolvedValue([]),
    getById: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    listHandoverContexts: vi.fn().mockResolvedValue([]),
    getMatchHandover: vi.fn().mockRejectedValue(new Error("none")),
    selectHandoverPoint: vi.fn(),
    proposeLocation: vi.fn(),
    respondLocationProposal: vi.fn(),
    updateSchedule: vi.fn(),
    confirmHandover: vi.fn(),
    generateQr: vi.fn(),
  },
}));

vi.mock("../services/journeyService", () => ({
  journeyService: {
    createJourney: vi.fn(),
  },
}));

describe("Location-Aware Lost & Found Frontend Features", () => {
  it("supports manual location entry and only requests GPS when clicked", async () => {
    const user = userEvent.setup();
    const getCurrentPosition = vi.fn((_ok, err) => err({ code: 1 }));
    Object.defineProperty(navigator, "geolocation", {
      value: { getCurrentPosition },
      configurable: true,
    });

    vi.mocked(itemService.createLost).mockResolvedValueOnce({
      id: 41,
      owner_id: 1,
      report_type: "lost",
      item_name: "Black Laptop Bag",
      category: "bag",
      description: "Lost on campus bus",
      identifying_features: {},
      has_image: false,
      has_private_verification: false,
      location: "College Bus Stop A",
      location_category: "Bus",
      location_description: "Near front gate shelter",
      reported_at: "2026-10-15T09:00:00Z",
      status: "active",
      created_at: "2026-10-15T09:00:00Z",
      updated_at: "2026-10-15T09:00:00Z",
    });

    render(
      <MemoryRouter>
        <ReportLostPage />
      </MemoryRouter>
    );

    // Must NEVER auto-request GPS permission on page mount
    expect(getCurrentPosition).not.toHaveBeenCalled();

    // User clicks "Use My Current Location" -> denied gracefully, no default coordinates assigned
    await user.click(
      screen.getByRole("button", { name: /Use My Current Location/i })
    );
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText(/GPS permission was denied or unavailable/i)
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Latitude/i)).toHaveValue(null);
    expect(screen.getByLabelText(/Longitude/i)).toHaveValue(null);

    await user.type(screen.getByLabelText(/Item name/i), "Black Laptop Bag");
    await user.type(
      screen.getByPlaceholderText(/Black laptop bag with a red keychain/i),
      "Lost on campus bus"
    );
    await user.type(screen.getByLabelText(/Lost location name/i), "College Bus Stop A");
    await user.selectOptions(screen.getByLabelText(/Location category/i), "Bus");
    await user.type(
      screen.getByLabelText(/Last-known location description/i),
      "Near front gate shelter"
    );

    await user.click(screen.getByRole("button", { name: /Submit Lost Report/i }));

    await waitFor(() => {
      expect(itemService.createLost).toHaveBeenCalledWith(
        expect.objectContaining({
          location: "College Bus Stop A",
          location_category: "Bus",
          location_description: "Near front gate shelter",
        })
      );
    });
  });

  it("submits found item location category, description, and coordinates", async () => {
    const user = userEvent.setup();
    vi.mocked(itemService.createFound).mockResolvedValueOnce({
      id: 42,
      owner_id: 2,
      report_type: "found",
      item_name: "Dark Backpack",
      category: "bag",
      description: "Found near railway platform",
      identifying_features: {},
      has_image: false,
      has_private_verification: false,
      location: "Platform 2",
      location_category: "Railway Station",
      location_description: "Left near ticket counter",
      latitude: 17.4485,
      longitude: 78.356,
      reported_at: "2026-10-15T09:30:00Z",
      status: "active",
      created_at: "2026-10-15T09:30:00Z",
      updated_at: "2026-10-15T09:30:00Z",
    });

    render(
      <MemoryRouter>
        <ReportFoundPage />
      </MemoryRouter>
    );

    await user.type(screen.getByLabelText(/Item name/i), "Dark Backpack");
    await user.type(
      screen.getByPlaceholderText(/Found a dark-coloured backpack/i),
      "Found near railway platform"
    );
    await user.type(screen.getByLabelText(/Found location name/i), "Platform 2");
    await user.selectOptions(
      screen.getByLabelText(/Location category/i),
      "Railway Station"
    );
    await user.type(
      screen.getByLabelText(/Additional location description/i),
      "Left near ticket counter"
    );
    await user.type(screen.getByLabelText(/Latitude/i), "17.4485");
    await user.type(screen.getByLabelText(/Longitude/i), "78.3560");
    await user.click(screen.getByRole("button", { name: /Confirm Location/i }));

    await user.click(screen.getByRole("button", { name: /Submit Found Report/i }));

    await waitFor(() => {
      expect(itemService.createFound).toHaveBeenCalledWith(
        expect.objectContaining({
          location: "Platform 2",
          location_category: "Railway Station",
          location_description: "Left near ticket counter",
          latitude: 17.4485,
          longitude: 78.356,
        })
      );
    });
  });

  it("submits without location when cleared, stages GPS until confirmed, and searches address", async () => {
    const user = userEvent.setup();
    vi.mocked(itemService.createLost).mockClear();

    // 1. Mock geolocation success -> staged in draft, NOT saved unless Confirmed
    const getCurrentPosition = vi.fn((ok) =>
      ok({ coords: { latitude: 12.9716, longitude: 77.5946, accuracy: 25 } })
    );
    Object.defineProperty(navigator, "geolocation", {
      value: { getCurrentPosition },
      configurable: true,
    });

    // 2. Mock free Nominatim address search
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          place_id: 101,
          display_name: "Central Library, University Campus",
          lat: "12.9750",
          lon: "77.5990",
        },
      ],
    });
    vi.stubGlobal("fetch", fetchMock);

    vi.mocked(itemService.createLost).mockResolvedValue({
      id: 99,
      owner_id: 1,
      report_type: "lost",
      item_name: "Silver Keyring",
      category: "keys",
      description: "Lost silver keyring",
      identifying_features: {},
      has_image: false,
      has_private_verification: false,
      location: null,
      location_category: null,
      latitude: null,
      longitude: null,
      reported_at: "2026-10-15T09:00:00Z",
      status: "active",
      created_at: "2026-10-15T09:00:00Z",
      updated_at: "2026-10-15T09:00:00Z",
    });

    render(
      <MemoryRouter>
        <ReportLostPage />
      </MemoryRouter>
    );

    // Search address via Nominatim -> shows draft coordinates, pending confirmation
    await user.type(
      screen.getByLabelText(/Search location by address or place name/i),
      "Central Library"
    );
    await user.click(screen.getByRole("button", { name: /Search Address/i }));
    await waitFor(() => {
      expect(screen.getByText(/Draft Coordinates \(Not Yet Saved\)/i)).toBeInTheDocument();
      expect(screen.getByText(/Pending Confirmation/i)).toBeInTheDocument();
    });

    // Click "Use My Current Location" -> updates draft, still pending confirmation
    await user.click(screen.getByRole("button", { name: /Use My Current Location/i }));
    expect(screen.getByText(/Detected position on map/i)).toBeInTheDocument();
    expect(screen.getByText(/Pending Confirmation/i)).toBeInTheDocument();

    // Confirm location -> turns into Confirmed Coordinates
    await user.click(screen.getByRole("button", { name: /Confirm Location/i }));
    expect(screen.getByText(/Confirmed Coordinates:/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Location confirmed and ready to save with your report\./i)
    ).toBeInTheDocument();

    // Clear Location -> removes all coordinates and location fields cleanly
    await user.click(screen.getByRole("button", { name: /Clear Location/i }));
    expect(screen.getByLabelText(/Latitude/i)).toHaveValue(null);
    expect(screen.getByLabelText(/Longitude/i)).toHaveValue(null);

    await user.type(screen.getByLabelText(/Item name/i), "Silver Keyring");
    await user.type(
      screen.getByPlaceholderText(/Black laptop bag with a red keychain/i),
      "Lost silver keyring"
    );
    await user.click(screen.getByRole("button", { name: /Submit Lost Report/i }));

    await waitFor(() => {
      expect(itemService.createLost).toHaveBeenCalledWith(
        expect.objectContaining({
          location: undefined,
          latitude: undefined,
          longitude: undefined,
        })
      );
    });
    vi.unstubAllGlobals();
  });

  it("never saves unconfirmed GPS coordinates when user submits without clicking Confirm Location", async () => {
    const user = userEvent.setup();
    vi.mocked(itemService.createFound).mockClear();
    const getCurrentPosition = vi.fn((ok) =>
      ok({ coords: { latitude: 12.9716, longitude: 77.5946, accuracy: 40 } })
    );
    Object.defineProperty(navigator, "geolocation", {
      value: { getCurrentPosition },
      configurable: true,
    });
    vi.mocked(itemService.createFound).mockResolvedValueOnce({
      id: 100,
      owner_id: 2,
      report_type: "found",
      item_name: "Blue Umbrella",
      category: "other",
      description: "Blue umbrella found",
      identifying_features: {},
      has_image: false,
      has_private_verification: false,
      location: null,
      latitude: null,
      longitude: null,
      reported_at: "2026-10-15T09:00:00Z",
      status: "active",
      created_at: "2026-10-15T09:00:00Z",
      updated_at: "2026-10-15T09:00:00Z",
    });

    render(
      <MemoryRouter>
        <ReportFoundPage />
      </MemoryRouter>
    );

    await user.click(screen.getByRole("button", { name: /Use My Current Location/i }));
    expect(screen.getByText(/Pending Confirmation/i)).toBeInTheDocument();

    // Submit WITHOUT clicking Confirm Location -> GPS coords must NOT be saved
    await user.type(screen.getByLabelText(/Item name/i), "Blue Umbrella");
    await user.type(
      screen.getByPlaceholderText(/Found a dark-coloured backpack/i),
      "Blue umbrella found"
    );
    await user.click(screen.getByRole("button", { name: /Submit Found Report/i }));

    await waitFor(() => {
      expect(itemService.createFound).toHaveBeenCalledWith(
        expect.objectContaining({
          latitude: undefined,
          longitude: undefined,
        })
      );
    });
  });

  it("renders OpenStreetMap Leaflet container and distance on MatchDetailsPage", async () => {
    vi.mocked(matchService.getMatchDetail).mockResolvedValueOnce({
      match_id: 88,
      lost_item_id: 10,
      found_item_id: 20,
      overall_score: 0.85,
      evidence_coverage: 1.0,
      signals: {
        image: 0.89,
        semantic: 0.78,
        attributes: 0.9,
        journey: 0.85,
        location_time: 0.88,
      },
      missing_signals: [],
      conflicting_attributes: [],
      candidate_tier: "strong_candidate",
      explanation: "Strong alignment across visual and transit location signals.",
      location_context: {
        lost_location: {
          location_name: "College Bus Stop A",
          location_category: "Bus",
          location_description: "Near main gate",
          approximate_latitude: 17.4401,
          approximate_longitude: 78.3489,
          event_time: "2026-10-15T09:00:00Z",
          is_approximate: false,
        },
        found_location: {
          location_name: "Bus Stop B",
          location_category: "Bus",
          location_description: null,
          approximate_latitude: 17.449,
          approximate_longitude: 78.356,
          event_time: "2026-10-15T09:30:00Z",
          is_approximate: true,
        },
        distance_km: 1.2,
        time_delta_hours: 0.5,
        location_relation: "nearby_area_and_route_connected",
        time_relation: "immediate_time_window",
        evaluation_note: "1.2 km apart, 0.5h delta.",
      },
      status: "suggested",
      created_at: "2026-10-15T09:35:00Z",
    });
    vi.mocked(itemService.getItem).mockResolvedValueOnce({
      id: 10,
      owner_id: 1,
      report_type: "lost",
      item_name: "Black Laptop Bag",
      category: "bag",
      description: "Black laptop bag",
      identifying_features: {},
      has_image: false,
      has_private_verification: false,
      location: "College Bus Stop A",
      location_category: "Bus",
      reported_at: "2026-10-15T09:00:00Z",
      status: "active",
      created_at: "2026-10-15T09:00:00Z",
      updated_at: "2026-10-15T09:00:00Z",
    });

    render(
      <MemoryRouter initialEntries={["/matches/88"]}>
        <Routes>
          <Route path="/matches/:matchId" element={<MatchDetailsPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId("location-map-container")).toBeInTheDocument();
      expect(screen.getByText(/Approx\. 1\.2 km apart/i)).toBeInTheDocument();
      expect(screen.getByText(/1\.2 km apart, 0\.5h delta\./i)).toBeInTheDocument();
      expect(screen.getAllByText(/Bus Stop B/i).length).toBeGreaterThanOrEqual(1);
      expect(
        screen.getByText(/exact finder notes and personal addresses are never exposed/i)
      ).toBeInTheDocument();
    });
  });

  it("renders ItemDetailsPage location fields and honest missing-coordinates state", async () => {
    vi.mocked(itemService.getItem).mockResolvedValueOnce({
      id: 55,
      owner_id: 1,
      report_type: "lost",
      item_name: "Silver Watch",
      category: "accessories",
      description: "Lost near campus library.",
      identifying_features: {},
      has_image: false,
      has_private_verification: false,
      location: "Central Library",
      location_category: "College",
      location_description: "Second floor reading room",
      latitude: null,
      longitude: null,
      reported_at: "2026-10-15T11:00:00Z",
      status: "active",
      created_at: "2026-10-15T11:00:00Z",
      updated_at: "2026-10-15T11:00:00Z",
    });

    render(
      <MemoryRouter initialEntries={["/items/55"]}>
        <Routes>
          <Route path="/items/:itemId" element={<ItemDetailsPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Central Library/i)).toBeInTheDocument();
      expect(screen.getByText("College")).toBeInTheDocument();
      expect(screen.getByText(/Second floor reading room/i)).toBeInTheDocument();
      expect(screen.getByText(/Map Coordinates Not Provided/i)).toBeInTheDocument();
    });
  });

  it("supports approximate coordinate privacy rounding and renders RecoveryPointsPage Leaflet map", async () => {
    const user = userEvent.setup();
    vi.mocked(recoveryPointService.list).mockResolvedValueOnce([
      {
        id: 1,
        name: "Campus Security Desk (DEMO DATA)",
        description: "Synthetic demo handover booth",
        location: "Main Gate Security Office",
        latitude: 17.4401,
        longitude: 78.3489,
        qr_code_path: "qr_codes/recovery_point_1.png",
        is_active: true,
        is_synthetic_demo: true,
        created_at: "2026-10-15T09:00:00Z",
      },
    ]);

    render(
      <MemoryRouter>
        <ReportFoundPage />
      </MemoryRouter>
    );

    await user.type(screen.getByLabelText(/Latitude/i), "17.44856");
    await user.type(screen.getByLabelText(/Longitude/i), "78.35609");
    await user.click(
      screen.getByLabelText(/Use approximate coordinates only/i)
    );
    expect(screen.getByLabelText(/Latitude/i)).toHaveValue(17.45);
    expect(screen.getByLabelText(/Longitude/i)).toHaveValue(78.36);

    cleanup();

    render(
      <MemoryRouter>
        <AuthProvider>
          <RecoveryPointsPage />
        </AuthProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Recovery Points Map/i)).toBeInTheDocument();
      expect(screen.getByTestId("location-map-container")).toBeInTheDocument();
      expect(
        screen.getAllByText(/Campus Security Desk \(DEMO DATA\)/i).length
      ).toBeGreaterThanOrEqual(1);
      expect(
        screen.getByRole("link", { name: /Open Destination Page/i })
      ).toHaveAttribute("href", "/recovery-points/1");
      expect(
        screen.getByRole("button", { name: /Download QR/i })
      ).toBeInTheDocument();
    });

    // Updating QR destination base URL to local network IP updates the rendered destination
    const baseInput = screen.getByLabelText(/QR destination base URL/i);
    await user.clear(baseInput);
    await user.type(baseInput, "http://192.168.1.42:5173");
    expect(
      screen.getByText("http://192.168.1.42:5173/recovery-points/1")
    ).toBeInTheDocument();

    cleanup();
    vi.mocked(recoveryPointService.getById).mockResolvedValueOnce({
      id: 1,
      name: "Campus Security Desk (DEMO DATA)",
      description: "Synthetic demo handover booth",
      location: "Main Gate Security Office",
      latitude: 17.4401,
      longitude: 78.3489,
      qr_code_path: "qr_codes/recovery_point_1.png",
      is_active: true,
      is_synthetic_demo: true,
      created_at: "2026-10-15T09:00:00Z",
    });

    render(
      <MemoryRouter initialEntries={["/recovery-points/1"]}>
        <Routes>
          <Route path="/recovery-points/:pointId" element={<RecoveryPointDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Public Recovery Desk Information/i)).toBeInTheDocument();
      expect(
        screen.getByText(/does not automatically verify item ownership/i)
      ).toBeInTheDocument();
    });
  });

  it("distinguishes lost location, found location, and selected handover point without substituting demo locations", async () => {
    const user = userEvent.setup();
    vi.mocked(recoveryPointService.list).mockResolvedValueOnce([
      {
        id: 1,
        name: "Vignan Campus Security Gate (DEMO DATA)",
        description: "Demo desk at main gate",
        location: "Vignan University Main Gate, Vadlamudi",
        latitude: 16.2334,
        longitude: 80.5509,
        qr_code_path: "qr_codes/recovery_point_1.png",
        is_active: true,
        is_synthetic_demo: true,
        created_at: "2026-12-27T09:00:00Z",
      },
      {
        id: 2,
        name: "Guntur NTR Bus Stand Helpdesk (DEMO DATA)",
        description: "Demo transit desk",
        location: "NTR Bus Station (RTC Bus Stand) Enquiry Counter, Guntur",
        latitude: 16.2956,
        longitude: 80.4561,
        qr_code_path: "qr_codes/recovery_point_2.png",
        is_active: true,
        is_synthetic_demo: true,
        created_at: "2026-12-27T09:00:00Z",
      },
    ]);

    vi.mocked(recoveryPointService.listHandoverContexts).mockResolvedValueOnce([
      {
        match_id: 20,
        lost_item_id: 12,
        lost_item_name: "Black Bag",
        found_item_id: 13,
        found_item_name: "Black Bag",
        match_status: "under_review",
        overall_score: 0.7533,
        user_role: "owner",
        lost_location: {
          location_name: "Vignan University, Vadlamudi",
          location_category: "College",
          approximate_latitude: 16.2334,
          approximate_longitude: 80.5509,
          is_approximate: false,
        },
        found_location: {
          location_name: "Vijayawada Bus Stand",
          location_category: "Bus",
          approximate_latitude: 16.509,
          approximate_longitude: 80.616,
          is_approximate: true,
        },
        selected_recovery_point: null,
        proposed_by_role: null,
        owner_agreed: false,
        finder_agreed: false,
        mutually_agreed: false,
      },
    ]);

    vi.mocked(recoveryPointService.selectHandoverPoint).mockResolvedValueOnce({
      match_id: 20,
      lost_item_id: 12,
      lost_item_name: "Black Bag",
      found_item_id: 13,
      found_item_name: "Black Bag",
      match_status: "verified",
      overall_score: 0.7533,
      user_role: "owner",
      lost_location: {
        location_name: "Vignan University, Vadlamudi",
        location_category: "College",
        approximate_latitude: 16.2334,
        approximate_longitude: 80.5509,
        is_approximate: false,
      },
      found_location: {
        location_name: "Vijayawada Bus Stand",
        location_category: "Bus",
        approximate_latitude: 16.509,
        approximate_longitude: 80.616,
        is_approximate: true,
      },
      selected_recovery_point: {
        id: 2,
        name: "Guntur NTR Bus Stand Helpdesk (DEMO DATA)",
        description: "Demo transit desk",
        location: "NTR Bus Station (RTC Bus Stand) Enquiry Counter, Guntur",
        latitude: 16.2956,
        longitude: 80.4561,
        qr_code_path: "qr_codes/recovery_point_2.png",
        is_active: true,
        is_synthetic_demo: true,
        created_at: "2026-12-27T09:00:00Z",
      },
      proposed_by_role: "owner",
      owner_agreed: true,
      finder_agreed: false,
      mutually_agreed: false,
    });

    render(
      <MemoryRouter initialEntries={["/recovery-points?matchId=20"]}>
        <AuthProvider>
          <RecoveryPointsPage />
        </AuthProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Match Handover & Location Comparison/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Vignan University, Vadlamudi/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/Vijayawada Bus Stand/i).length).toBeGreaterThan(0);
      expect(screen.getByText(/No handover point selected yet/i)).toBeInTheDocument();
    });

    await user.selectOptions(
      screen.getByLabelText(/Choose Safe Handover Point for Match #20/i),
      "2"
    );
    await user.click(
      screen.getByRole("button", { name: /Propose \/ Select Handover Point/i })
    );

    await waitFor(() => {
      expect(recoveryPointService.selectHandoverPoint).toHaveBeenCalledWith(20, 2);
      expect(
        screen.getByText(/Proposed by you — awaiting counterparty confirmation/i)
      ).toBeInTheDocument();
      expect(screen.getAllByText(/16\.2956, 80\.4561/).length).toBeGreaterThanOrEqual(2);
    });
  });

  it("enforces HTTPS VITE_PUBLIC_APP_URL in production QR URLs and supports local dev URLs", () => {
    // Local dev supports localhost, LAN IP, or configured URL
    const devOrigin = resolvePublicAppOrigin({
      envPublicUrl: "",
      windowOrigin: "http://localhost:5173",
      isProd: false,
    });
    expect(devOrigin.origin).toBe("http://localhost:5173");
    expect(
      buildRecoveryPointDestinationUrl(2, "http://192.168.1.42:5173", { isProd: false }).url
    ).toBe("http://192.168.1.42:5173/recovery-points/2");

    // Production uses VITE_PUBLIC_APP_URL HTTPS domain
    const prodOrigin = resolvePublicAppOrigin({
      envPublicUrl: "https://findit.example.com/",
      windowOrigin: "http://localhost:5173",
      isProd: true,
    });
    expect(prodOrigin.origin).toBe("https://findit.example.com");
    expect(prodOrigin.error).toBeNull();
    expect(
      buildRecoveryPointDestinationUrl(3, prodOrigin.origin!, { isProd: true }).url
    ).toBe("https://findit.example.com/recovery-points/3");

    // Production rejects missing/localhost/LAN/http QR origins
    const missingProd = resolvePublicAppOrigin({
      envPublicUrl: "",
      windowOrigin: "http://localhost:5173",
      isProd: true,
    });
    expect(missingProd.origin).toBeNull();
    expect(missingProd.error).toMatch(/VITE_PUBLIC_APP_URL/i);

    for (const forbidden of [
      "http://localhost:5173",
      "https://localhost:5173",
      "http://127.0.0.1:5173",
      "http://192.168.1.42:5173",
      "https://10.0.0.5:5173",
      "http://findit.example.com",
    ]) {
      const checked = buildRecoveryPointDestinationUrl(3, forbidden, { isProd: true });
      expect(checked.url).toBeNull();
      expect(checked.error).toBeTruthy();
    }
  });

  it("shows Item Owner & Finder responsibilities, requires auth for handover details, and supports explicit confirmation", async () => {
    const user = userEvent.setup();

    // Unauthenticated QR scan displays PUBLIC desk details only and prompts Sign In
    vi.mocked(recoveryPointService.getById).mockResolvedValueOnce({
      id: 2,
      name: "Guntur NTR Bus Stand Helpdesk (DEMO DATA)",
      description: "Public transit helpdesk",
      location: "NTR Bus Station Counter, Guntur",
      latitude: 16.2956,
      longitude: 80.4561,
      qr_code_path: "qr_codes/recovery_point_2.png",
      is_active: true,
      is_synthetic_demo: true,
      created_at: "2026-12-27T09:00:00Z",
    });

    render(
      <MemoryRouter initialEntries={["/recovery-points/2"]}>
        <Routes>
          <Route path="/recovery-points/:pointId" element={<RecoveryPointDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Public Recovery Desk Information/i)).toBeInTheDocument();
      expect(
        screen.getByText(/restricted to authenticated match participants/i)
      ).toBeInTheDocument();
    });
    expect(recoveryPointService.listHandoverContexts).not.toHaveBeenCalled();

    cleanup();

    // Authenticated match owner views MatchDetailsPage with participant roles & explicitly confirms receipt
    vi.mocked(matchService.getMatchDetail).mockResolvedValueOnce({
      match_id: 20,
      lost_item_id: 12,
      found_item_id: 13,
      overall_score: 0.7533,
      evidence_coverage: 0.85,
      signals: {
        image: 0.85,
        semantic: 0.73,
        attributes: 1.0,
        journey: null,
        location_time: 0.35,
      },
      missing_signals: ["journey"],
      conflicting_attributes: [],
      candidate_tier: "strong_candidate",
      explanation: "Bag match.",
      status: "verified",
      created_at: "2026-12-27T09:00:00Z",
    });
    vi.mocked(itemService.getItem).mockResolvedValueOnce({
      id: 12,
      owner_id: 1,
      report_type: "lost",
      item_name: "Black Laptop Bag",
      description: "Lost at Vignan",
      identifying_features: {},
      has_image: false,
      has_private_verification: false,
      reported_at: "2026-12-27T08:50:00Z",
      status: "active",
      created_at: "2026-12-27T08:50:00Z",
      updated_at: "2026-12-27T08:50:00Z",
    });

    const baseCtx = {
      match_id: 20,
      lost_item_id: 12,
      lost_item_name: "Black Laptop Bag",
      found_item_id: 13,
      found_item_name: "Found Black Bag",
      match_status: "verified",
      overall_score: 0.7533,
      user_role: "owner",
      lost_location: {
        location_name: "Vignan University, Vadlamudi",
        is_approximate: false,
      },
      found_location: {
        location_name: "Vijayawada Bus Stand",
        is_approximate: true,
      },
      selected_recovery_point: {
        id: 2,
        name: "Guntur NTR Bus Stand Helpdesk (DEMO DATA)",
        location: "NTR Bus Station Counter, Guntur",
        latitude: 16.2956,
        longitude: 80.4561,
        is_active: true,
        is_synthetic_demo: true,
        created_at: "2026-12-27T09:00:00Z",
      },
      proposed_by_role: "owner",
      owner_agreed: true,
      finder_agreed: true,
      mutually_agreed: true,
      handover_status: "ready_for_handover",
      owner_participant: {
        role: "owner",
        role_label: "Item Owner",
        display_name: "Arjun Owner",
        responsibility: "Receives the item at the agreed handover location",
        point_agreed: true,
        handover_confirmed: false,
      },
      finder_participant: {
        role: "finder",
        role_label: "Finder",
        display_name: "Kavya Finder",
        responsibility: "Brings the found item to the agreed handover location",
        point_agreed: true,
        handover_confirmed: true,
        handover_confirmed_at: "2026-12-27T11:00:00Z",
      },
      owner_handover_confirmed: false,
      finder_handover_confirmed: true,
      handover_completed: false,
    };
    vi.mocked(recoveryPointService.getMatchHandover).mockResolvedValueOnce(baseCtx);
    vi.mocked(recoveryPointService.confirmHandover).mockResolvedValueOnce({
      ...baseCtx,
      handover_status: "completed",
      owner_handover_confirmed: true,
      handover_completed: true,
      owner_participant: {
        ...baseCtx.owner_participant,
        handover_confirmed: true,
        handover_confirmed_at: "2026-12-27T11:10:00Z",
      },
    });

    render(
      <MemoryRouter initialEntries={["/matches/20"]}>
        <Routes>
          <Route path="/matches/:matchId" element={<MatchDetailsPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText("Arjun Owner").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("Kavya Finder").length).toBeGreaterThanOrEqual(1);
      expect(
        screen.getByText(/Brings the found item to the agreed handover location/i)
      ).toBeInTheDocument();
      expect(
        screen.getByText(/Receives the item at the agreed handover location/i)
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /Confirm Item Received/i }));

    await waitFor(() => {
      expect(recoveryPointService.confirmHandover).toHaveBeenCalledWith(20);
      expect(
        screen.getByText(/Handover Completed & Explicitly Confirmed by Both Parties/i)
      ).toBeInTheDocument();
    });
  });

  it("allows Finder to view Owner-proposed recovery point with landmark/coordinates and confirm directly without proposing a different location", async () => {
    const user = userEvent.setup();
    vi.mocked(recoveryPointService.list).mockResolvedValueOnce([
      {
        id: 1,
        name: "Other Campus Desk (DEMO DATA)",
        location: "South Block Lobby",
        landmark: "Opposite Canteen",
        latitude: 16.2301,
        longitude: 80.5488,
        is_active: true,
        is_synthetic_demo: true,
        created_at: "2026-12-27T09:00:00Z",
      },
      {
        id: 2,
        name: "Vignan Main Gate Security Desk (DEMO DATA)",
        location: "Vignan University Main Gate, Vadlamudi",
        landmark: "Beside Security Cabin",
        latitude: 16.2334,
        longitude: 80.5509,
        is_active: true,
        is_synthetic_demo: true,
        created_at: "2026-12-27T09:00:00Z",
      },
    ]);

    const proposedByOwnerCtx = {
      match_id: 35,
      lost_item_id: 101,
      lost_item_name: "Black Laptop Bag",
      found_item_id: 102,
      found_item_name: "Dark Backpack",
      match_status: "suggested",
      overall_score: 0.85,
      user_role: "finder",
      lost_location: {
        location_name: "Vignan Gate",
        approximate_latitude: 16.233,
        approximate_longitude: 80.551,
        is_approximate: true,
      },
      found_location: {
        location_name: "Vijayawada Bus Stand",
        approximate_latitude: 16.5089,
        approximate_longitude: 80.6156,
        is_approximate: false,
      },
      selected_recovery_point: {
        id: 2,
        name: "Vignan Main Gate Security Desk (DEMO DATA)",
        location: "Vignan University Main Gate, Vadlamudi",
        landmark: "Beside Security Cabin",
        latitude: 16.2334,
        longitude: 80.5509,
        is_active: true,
        is_synthetic_demo: true,
        created_at: "2026-12-27T09:00:00Z",
      },
      google_maps_url: "https://www.google.com/maps/dir/?api=1&destination=16.2334,80.5509",
      proposed_by_role: "owner",
      owner_agreed: true,
      finder_agreed: false,
      mutually_agreed: false,
      handover_status: "proposed",
      owner_participant: {
        role: "owner",
        role_label: "Item Owner",
        display_name: "Rahul Owner",
        responsibility: "Receives the item at the agreed handover location",
        point_agreed: true,
        handover_confirmed: false,
      },
      finder_participant: {
        role: "finder",
        role_label: "Finder",
        display_name: "Priya Finder",
        responsibility: "Brings the found item to the agreed handover location",
        point_agreed: false,
        handover_confirmed: false,
      },
      owner_handover_confirmed: false,
      finder_handover_confirmed: false,
      handover_completed: false,
      qr_scan_notice: "Public desk info only.",
    };

    vi.mocked(recoveryPointService.listHandoverContexts).mockResolvedValueOnce([
      proposedByOwnerCtx,
    ]);
    vi.mocked(recoveryPointService.selectHandoverPoint).mockResolvedValueOnce({
      ...proposedByOwnerCtx,
      finder_agreed: true,
      mutually_agreed: true,
      handover_status: "ready_for_handover",
      finder_participant: {
        ...proposedByOwnerCtx.finder_participant,
        point_agreed: true,
      },
    });

    render(
      <MemoryRouter initialEntries={["/recovery-points"]}>
        <AuthProvider>
          <RecoveryPointsPage />
        </AuthProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(
        screen.getAllByText(/Vignan Main Gate Security Desk \(DEMO DATA\)/i).length
      ).toBeGreaterThanOrEqual(1);
      expect(
        screen.getAllByText(/Vignan University Main Gate, Vadlamudi/i).length
      ).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/Beside Security Cabin/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/16\.2334, 80\.5509/).length).toBeGreaterThanOrEqual(2);
      expect(
        screen.getAllByText(/Selected Recovery Point: Vignan Main Gate Security Desk/i).length
      ).toBeGreaterThanOrEqual(1);
    });

    const confirmBtn = screen.getByRole("button", {
      name: /Confirm Mutual Handover Point/i,
    });
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(recoveryPointService.selectHandoverPoint).toHaveBeenCalledWith(35, 2);
      expect(screen.getAllByText(/Handover Location Confirmed/i).length).toBeGreaterThanOrEqual(
        1
      );
    });
  });

  it("supports admin Use My Current Location, Select Location on Map, live marker sync, and rejects invalid/accidental coordinates like 0,12", async () => {
    const user = userEvent.setup();
    sessionStorage.setItem(
      "findit_user",
      JSON.stringify({
        id: 1,
        full_name: "Admin Coordinator",
        email: "admin@example.com",
        role: "admin",
        is_active: true,
        created_at: "2026-12-27T08:00:00Z",
      })
    );

    let capturedMapClick: ((evt: { latlng: { lat: number; lng: number } }) => void) | null =
      null;
    const mockSetLatLng = vi.fn();
    const mockSetView = vi.fn();
    const mockMarker = {
      addTo: vi.fn(),
      setLatLng: mockSetLatLng,
      on: vi.fn(),
      remove: vi.fn(),
      getLatLng: vi.fn(() => ({ lat: 16.2334, lng: 80.5509 })),
    };
    mockMarker.addTo.mockReturnValue(mockMarker);

    const mockMap = {
      setView: mockSetView,
      getZoom: vi.fn(() => 14),
      on: vi.fn((event: string, handler: (evt: { latlng: { lat: number; lng: number } }) => void) => {
        if (event === "click") {
          capturedMapClick = handler;
        }
      }),
      remove: vi.fn(),
    };

    const mapSpy = vi.spyOn(L, "map").mockReturnValue(mockMap as unknown as L.Map);
    const tileLayerSpy = vi
      .spyOn(L, "tileLayer")
      .mockReturnValue({ addTo: vi.fn() } as unknown as L.TileLayer);
    const markerSpy = vi
      .spyOn(L, "marker")
      .mockReturnValue(mockMarker as unknown as L.Marker);

    try {
      const getCurrentPosition = vi.fn((ok) =>
        ok({ coords: { latitude: 16.506174, longitude: 80.648015, accuracy: 18 } })
      );
      Object.defineProperty(navigator, "geolocation", {
        value: { getCurrentPosition },
        configurable: true,
      });

      vi.mocked(recoveryPointService.list).mockResolvedValue([]);
      vi.mocked(recoveryPointService.listHandoverContexts).mockResolvedValue([]);
      vi.mocked(recoveryPointService.create).mockResolvedValueOnce({
        id: 77,
        name: "Central Transit Security Desk",
        location: "Main Concourse, Vijayawada",
        landmark: "Beside Ticket Hall",
        latitude: 16.512345,
        longitude: 80.623456,
        is_active: true,
        is_synthetic_demo: false,
        created_at: "2026-12-28T09:00:00Z",
      });

      render(
        <MemoryRouter initialEntries={["/recovery-points"]}>
          <AuthProvider>
            <RecoveryPointsPage />
          </AuthProvider>
        </MemoryRouter>
      );

      await waitFor(() => {
        expect(
          screen.getByText(/Add Configurable Recovery Point \(Admin\)/i)
        ).toBeInTheDocument();
      });

      // Must NEVER silently request current location on mount
      expect(getCurrentPosition).not.toHaveBeenCalled();

      const latInput = screen.getByLabelText(/Recovery point latitude/i) as HTMLInputElement;
      const lonInput = screen.getByLabelText(/Recovery point longitude/i) as HTMLInputElement;
      const mapEl = screen.getByTestId("admin-recovery-point-map");

      // 1. Click "Use My Current Location" -> requests geolocation, populates inputs, updates map marker
      await user.click(
        screen.getByRole("button", { name: /Use My Current Location/i })
      );
      expect(getCurrentPosition).toHaveBeenCalledTimes(1);
      expect(latInput.value).toBe("16.506174");
      expect(lonInput.value).toBe("80.648015");
      expect(mapEl).toHaveAttribute("data-marker-lat", "16.506174");
      expect(mapEl).toHaveAttribute("data-marker-lon", "80.648015");
      expect(screen.getByText(/Current location captured/i)).toBeInTheDocument();

      // 2. Activate "Select Location on Map" and simulate clicking OpenStreetMap
      await user.click(
        screen.getByRole("button", { name: /Select Location on Map/i })
      );
      expect(capturedMapClick).toBeTruthy();
      act(() => {
        capturedMapClick?.({ latlng: { lat: 16.512345, lng: 80.623456 } });
      });
      expect(latInput.value).toBe("16.512345");
      expect(lonInput.value).toBe("80.623456");
      expect(mapEl).toHaveAttribute("data-marker-lat", "16.512345");
      expect(mapEl).toHaveAttribute("data-marker-lon", "80.623456");
      expect(mockSetLatLng).toHaveBeenCalledWith([16.512345, 80.623456]);
      expect(screen.getByText(/Map location selected/i)).toBeInTheDocument();

      // 3. Reject accidental default coordinates (0, 12) and do not place marker or call create()
      await user.clear(latInput);
      await user.type(latInput, "0");
      await user.clear(lonInput);
      await user.type(lonInput, "12");
      expect(mapEl).not.toHaveAttribute("data-marker-lat");
      expect(
        screen.getAllByText(/accidental default coordinate/i).length
      ).toBeGreaterThanOrEqual(1);

      await user.type(
        screen.getByLabelText(/Recovery point name/i),
        "Central Transit Security Desk"
      );
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () => [],
        })
      );
      await user.type(
        screen.getByLabelText(/Recovery point location/i),
        "Main Concourse, Vijayawada"
      );
      await user.click(
        screen.getByRole("button", { name: /Add Recovery Point/i })
      );
      expect(recoveryPointService.create).not.toHaveBeenCalled();

      // 4. Reject out-of-range coordinates (95, 80)
      await user.clear(latInput);
      await user.type(latInput, "95");
      await user.clear(lonInput);
      await user.type(lonInput, "80");
      expect(
        screen.getAllByText(/Latitude must be between -90 and 90/i).length
      ).toBeGreaterThanOrEqual(1);
      await user.click(
        screen.getByRole("button", { name: /Add Recovery Point/i })
      );
      expect(recoveryPointService.create).not.toHaveBeenCalled();

      // 5. Enter valid coordinates manually -> updates marker immediately and submits cleanly
      await user.clear(latInput);
      await user.type(latInput, "16.512345");
      await user.clear(lonInput);
      await user.type(lonInput, "80.623456");
      expect(mapEl).toHaveAttribute("data-marker-lat", "16.512345");
      expect(mapEl).toHaveAttribute("data-marker-lon", "80.623456");

      await user.click(
        screen.getByRole("button", { name: /Add Recovery Point/i })
      );
      await waitFor(() => {
        expect(recoveryPointService.create).toHaveBeenCalledWith(
          expect.objectContaining({
            name: "Central Transit Security Desk",
            location: "Main Concourse, Vijayawada",
            latitude: 16.512345,
            longitude: 80.623456,
          })
        );
      });

      // 6. Denied permission shows error and never overwrites coordinates with defaults
      const deniedGeo = vi.fn((_ok, err) => err({ code: 1 }));
      Object.defineProperty(navigator, "geolocation", {
        value: { getCurrentPosition: deniedGeo },
        configurable: true,
      });
      await user.click(
        screen.getByRole("button", { name: /Use My Current Location/i })
      );
      expect(screen.getByText(/Location permission denied/i)).toBeInTheDocument();
      expect(latInput.value).toBe("");
      expect(lonInput.value).toBe("");
    } finally {
      vi.unstubAllGlobals();
      mapSpy.mockRestore();
      tileLayerSpy.mockRestore();
      markerSpy.mockRestore();
    }
  });

  it("provides debounced OpenStreetMap location autocomplete, auto-populates coords/address/map marker, handles empty/error states, and preserves saved location when editing", async () => {
    const user = userEvent.setup();
    sessionStorage.setItem(
      "findit_user",
      JSON.stringify({
        id: 1,
        full_name: "Admin Coordinator",
        email: "admin@example.com",
        role: "admin",
        is_active: true,
        created_at: "2026-12-27T08:00:00Z",
      })
    );

    const mockSetLatLng = vi.fn();
    const mockSetView = vi.fn();
    const mockMarker = {
      addTo: vi.fn(),
      setLatLng: mockSetLatLng,
      on: vi.fn(),
      remove: vi.fn(),
      getLatLng: vi.fn(() => ({ lat: 16.2334, lng: 80.5509 })),
    };
    mockMarker.addTo.mockReturnValue(mockMarker);
    const mockMap = {
      setView: mockSetView,
      getZoom: vi.fn(() => 4),
      on: vi.fn(),
      remove: vi.fn(),
    };

    const mapSpy = vi.spyOn(L, "map").mockReturnValue(mockMap as unknown as L.Map);
    const tileLayerSpy = vi
      .spyOn(L, "tileLayer")
      .mockReturnValue({ addTo: vi.fn() } as unknown as L.TileLayer);
    const markerSpy = vi
      .spyOn(L, "marker")
      .mockReturnValue(mockMarker as unknown as L.Marker);

    const existingPoint = {
      id: 5,
      name: "Vignan Campus Security Gate",
      location: "Vignan University Main Gate, Vadlamudi, Andhra Pradesh, India",
      landmark: "Main Gate Security Cabin",
      latitude: 16.2334,
      longitude: 80.5509,
      is_active: true,
      is_synthetic_demo: false,
      created_at: "2026-12-28T09:00:00Z",
    };

    let callIndex = 0;
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      callIndex += 1;
      if (url.includes("Vignan")) {
        return {
          ok: true,
          json: async () => [
            {
              place_id: 1001,
              name: "Vignan's University",
              display_name: "Vignan's University, Vadlamudi, Guntur, Andhra Pradesh, India",
              lat: "16.233412",
              lon: "80.550945",
            },
            {
              // Invalid (0, 12) candidate from bad upstream data must be filtered out automatically
              place_id: 1002,
              name: "Invalid Null Eq",
              display_name: "Invalid Null Eq, Atlantic",
              lat: "0",
              lon: "12",
            },
          ],
        };
      }
      if (url.includes("NoSuchPlace")) {
        return { ok: true, json: async () => [] };
      }
      if (url.includes("ErrPlace") || callIndex > 0) {
        return { ok: false, status: 503, json: async () => ({}) };
      }
      return { ok: true, json: async () => [] };
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      vi.mocked(recoveryPointService.list).mockResolvedValue([existingPoint]);
      vi.mocked(recoveryPointService.listHandoverContexts).mockResolvedValue([]);
      vi.mocked(recoveryPointService.update).mockResolvedValueOnce({
        ...existingPoint,
        location: "Vignan's University, Vadlamudi, Guntur, Andhra Pradesh, India",
        latitude: 16.233412,
        longitude: 80.550945,
      });

      render(
        <MemoryRouter initialEntries={["/recovery-points"]}>
          <AuthProvider>
            <RecoveryPointsPage />
          </AuthProvider>
        </MemoryRouter>
      );

      await waitFor(() => {
        expect(
          screen.getAllByText("Vignan Campus Security Gate").length
        ).toBeGreaterThanOrEqual(1);
      });

      const locationInput = screen.getByLabelText(
        /Recovery point location/i
      ) as HTMLInputElement;
      const latInput = screen.getByLabelText(/Recovery point latitude/i) as HTMLInputElement;
      const lonInput = screen.getByLabelText(/Recovery point longitude/i) as HTMLInputElement;
      const mapEl = screen.getByTestId("admin-recovery-point-map");

      // 1. Type "Vi" (<3 chars) -> debounced search does NOT fire
      await user.type(locationInput, "Vi");
      expect(fetchMock).not.toHaveBeenCalled();

      // 2. Empty search result state
      await user.clear(locationInput);
      await user.type(locationInput, "NoSuchPlaceXYZ");
      await waitFor(
        () => {
          expect(
            screen.getByText(/No matching locations found/i)
          ).toBeInTheDocument();
        },
        { timeout: 2000 }
      );

      // 3. API error state handled gracefully
      await user.clear(locationInput);
      await user.type(locationInput, "ErrPlaceXYZ");
      await waitFor(
        () => {
          expect(
            screen.getByText(/Unable to load OpenStreetMap suggestions right now/i)
          ).toBeInTheDocument();
        },
        { timeout: 2000 }
      );

      // 4. Real place query -> shows place name + readable address, filters out invalid (0,12)
      await user.clear(locationInput);
      await user.type(locationInput, "Vignan");
      await waitFor(
        () => {
          expect(screen.getByText("Vignan's University")).toBeInTheDocument();
          expect(
            screen.getByText("Vadlamudi, Guntur, Andhra Pradesh, India")
          ).toBeInTheDocument();
        },
        { timeout: 2000 }
      );
      expect(screen.queryByText("Invalid Null Eq")).not.toBeInTheDocument();

      // 5. Clicking a suggestion automatically populates address, lat/lon, moves & zooms map immediately
      await user.click(screen.getByRole("option", { name: /Vignan's University/i }));
      expect(locationInput.value).toBe(
        "Vignan's University, Vadlamudi, Guntur, Andhra Pradesh, India"
      );
      expect(latInput.value).toBe("16.233412");
      expect(lonInput.value).toBe("80.550945");
      expect(mapEl).toHaveAttribute("data-marker-lat", "16.233412");
      expect(mapEl).toHaveAttribute("data-marker-lon", "80.550945");
      expect(mockSetView).toHaveBeenCalledWith([16.233412, 80.550945], 15);
      expect(
        screen.getByText(/Selected 'Vignan's University'/i)
      ).toBeInTheDocument();

      // 6. Editing an existing Recovery Point shows its saved location cleanly without opening unwanted dropdown
      await user.click(screen.getByRole("button", { name: /Edit Location/i }));
      expect(locationInput.value).toBe(
        "Vignan University Main Gate, Vadlamudi, Andhra Pradesh, India"
      );
      expect(latInput.value).toBe("16.2334");
      expect(lonInput.value).toBe("80.5509");
      expect(mapEl).toHaveAttribute("data-marker-lat", "16.233400");
      expect(mapEl).toHaveAttribute("data-marker-lon", "80.550900");
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

      // Admin can autocomplete a new place while editing and save updates cleanly
      await user.clear(locationInput);
      await user.type(locationInput, "Vignan");
      await waitFor(
        () => {
          expect(screen.getByRole("option", { name: /Vignan's University/i })).toBeInTheDocument();
        },
        { timeout: 2000 }
      );
      await user.click(screen.getByRole("option", { name: /Vignan's University/i }));
      await user.click(
        screen.getByRole("button", { name: /Save Recovery Point Changes/i })
      );
      await waitFor(() => {
        expect(recoveryPointService.update).toHaveBeenCalledWith(
          5,
          expect.objectContaining({
            location: "Vignan's University, Vadlamudi, Guntur, Andhra Pradesh, India",
            latitude: 16.233412,
            longitude: 80.550945,
          })
        );
      });
    } finally {
      vi.unstubAllGlobals();
      mapSpy.mockRestore();
      tileLayerSpy.mockRestore();
      markerSpy.mockRestore();
    }
  });

  it("supports Lost & Found location autocomplete with map marker sync and renders real OSRM routes on MatchDetailsPage including verified Recovery Point route and unavailable fallback", async () => {
    const user = userEvent.setup();
    clearRouteCache();

    // 1. Lost & Found reporting forms autocomplete + map marker + invalid (0,12) rejection
    const mockMap = {
      setView: vi.fn(),
      panTo: vi.fn(),
      getZoom: vi.fn(() => 4),
      on: vi.fn(),
      remove: vi.fn(),
      fitBounds: vi.fn(),
    };
    const mockMarker = {
      addTo: vi.fn(),
      setLatLng: vi.fn(),
      on: vi.fn(),
      remove: vi.fn(),
      bindPopup: vi.fn(),
      getLatLng: vi.fn(() => ({ lat: 16.2334, lng: 80.5509 })),
    };
    mockMarker.addTo.mockReturnValue(mockMarker);
    const mockPolyline = { addTo: vi.fn() };
    mockPolyline.addTo.mockReturnValue(mockPolyline);

    const mapSpy = vi.spyOn(L, "map").mockReturnValue(mockMap as unknown as L.Map);
    const tileLayerSpy = vi
      .spyOn(L, "tileLayer")
      .mockReturnValue({ addTo: vi.fn() } as unknown as L.TileLayer);
    const markerSpy = vi
      .spyOn(L, "marker")
      .mockReturnValue(mockMarker as unknown as L.Marker);
    const polylineSpy = vi
      .spyOn(L, "polyline")
      .mockReturnValue(mockPolyline as unknown as L.Polyline);

    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("nominatim.openstreetmap.org") && url.includes("Vignan")) {
        return {
          ok: true,
          json: async () => [
            {
              place_id: 201,
              name: "Vignan University Gate",
              display_name: "Vignan University Gate, Vadlamudi, Guntur, India",
              lat: "16.233400",
              lon: "80.550900",
            },
          ],
        };
      }
      if (url.includes("router.project-osrm.org/route/v1/driving/80.5509,16.2334;80.616,16.509")) {
        return {
          ok: true,
          json: async () => ({
            code: "Ok",
            routes: [
              {
                distance: 34200,
                duration: 2700,
                geometry: {
                  type: "LineString",
                  coordinates: [
                    [80.5509, 16.2334],
                    [80.585, 16.37],
                    [80.616, 16.509],
                  ],
                },
              },
            ],
          }),
        };
      }
      if (url.includes("router.project-osrm.org/route/v1/driving/80.5509,16.2334;80.6156,16.5089")) {
        return {
          ok: true,
          json: async () => ({
            code: "Ok",
            routes: [
              {
                distance: 33900,
                duration: 2580,
                geometry: {
                  type: "LineString",
                  coordinates: [
                    [80.5509, 16.2334],
                    [80.6, 16.4],
                    [80.6156, 16.5089],
                  ],
                },
              },
            ],
          }),
        };
      }
      if (url.includes("router.project-osrm.org")) {
        return { ok: false, status: 503, json: async () => ({}) };
      }
      return { ok: true, json: async () => [] };
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      vi.mocked(itemService.createFound).mockResolvedValueOnce({
        id: 202,
        owner_id: 2,
        report_type: "found",
        item_name: "Black Backpack",
        category: "bag",
        description: "Found near gate",
        identifying_features: {},
        has_image: false,
        has_private_verification: false,
        location: "Vignan University Gate, Vadlamudi, Guntur, India",
        latitude: 16.2334,
        longitude: 80.5509,
        reported_at: "2026-12-28T09:00:00Z",
        status: "active",
        created_at: "2026-12-28T09:00:00Z",
        updated_at: "2026-12-28T09:00:00Z",
      });

      render(
        <MemoryRouter>
          <ReportFoundPage />
        </MemoryRouter>
      );

      await user.type(screen.getByLabelText(/Item name/i), "Black Backpack");
      await user.type(
        screen.getByPlaceholderText(/Found a dark-coloured backpack/i),
        "Found near gate"
      );
      await user.type(screen.getByLabelText(/Found location name/i), "Vignan");
      await waitFor(
        () => {
          expect(
            screen.getByRole("option", { name: /Vignan University Gate/i })
          ).toBeInTheDocument();
        },
        { timeout: 2000 }
      );
      await user.click(screen.getByRole("option", { name: /Vignan University Gate/i }));
      expect(screen.getByTestId("location-picker-map")).toHaveAttribute(
        "data-marker-lat",
        "16.233400"
      );
      expect(screen.getByLabelText(/Latitude/i)).toHaveValue(16.2334);
      expect(screen.getByLabelText(/Longitude/i)).toHaveValue(80.5509);

      await user.click(screen.getByRole("button", { name: /Submit Found Report/i }));
      await waitFor(() => {
        expect(itemService.createFound).toHaveBeenCalledWith(
          expect.objectContaining({
            location: "Vignan University Gate, Vadlamudi, Guntur, India",
            latitude: 16.2334,
            longitude: 80.5509,
          })
        );
      });

      cleanup();

      // 2. Verified Match on MatchDetailsPage draws real OSRM Lost->Found + Handover Recovery routes
      const verifiedMatchDetail = {
        match_id: 91,
        lost_item_id: 11,
        found_item_id: 12,
        viewer_role: "owner" as const,
        overall_score: 0.89,
        evidence_coverage: 1.0,
        signals: {
          image: 0.9,
          semantic: 0.85,
          attributes: 0.95,
          journey: null,
          location_time: 0.78,
        },
        missing_signals: ["journey"],
        conflicting_attributes: [],
        candidate_tier: "strong_candidate",
        explanation: "Verified bag match.",
        location_context: {
          lost_location: {
            location_name: "Vignan University, Vadlamudi",
            approximate_latitude: 16.2334,
            approximate_longitude: 80.5509,
            is_approximate: false,
          },
          found_location: {
            location_name: "Vijayawada Bus Stand",
            approximate_latitude: 16.509,
            approximate_longitude: 80.616,
            is_approximate: true,
          },
          distance_km: 31.4,
          location_relation: "connected_city_corridor",
          time_relation: "compatible",
          evaluation_note: "31.4 km along campus-to-city transit.",
        },
        handover: {
          selected_recovery_point_id: 2,
          recovery_point_name: "Vijayawada PNBS Lost & Found Desk (DEMO DATA)",
          recovery_point_location: "PNBS Main Helpdesk, Vijayawada",
          recovery_point_latitude: 16.5089,
          recovery_point_longitude: 80.6156,
          is_synthetic_demo: true,
          owner_agreed: true,
          finder_agreed: true,
          mutually_agreed: true,
          handover_status: "ready_for_handover",
        },
        status: "verified" as const,
        created_at: "2026-12-28T09:00:00Z",
      };

      vi.mocked(matchService.getMatchDetail).mockResolvedValueOnce(verifiedMatchDetail);
      vi.mocked(itemService.getItem).mockResolvedValueOnce({
        id: 11,
        owner_id: 1,
        report_type: "lost",
        item_name: "Black Bag",
        description: "Lost at Vignan",
        identifying_features: {},
        has_image: false,
        has_private_verification: false,
        reported_at: "2026-12-28T08:00:00Z",
        status: "matched",
        created_at: "2026-12-28T08:00:00Z",
        updated_at: "2026-12-28T08:00:00Z",
      });

      render(
        <MemoryRouter initialEntries={["/matches/91"]}>
          <Routes>
            <Route path="/matches/:matchId" element={<MatchDetailsPage />} />
          </Routes>
        </MemoryRouter>
      );

      await waitFor(() => {
        expect(screen.getByTestId("route-summary-lost_to_found")).toHaveTextContent(
          /34\.2 km/i
        );
        expect(screen.getByTestId("route-summary-handover_route")).toHaveTextContent(
          /33\.9 km/i
        );
        expect(screen.getByLabelText("Map marker legend")).toBeInTheDocument();
        expect(screen.getByLabelText("Map route legend")).toBeInTheDocument();
      });
      // Both real road polylines drawn (no fake straight-line fallback needed)
      expect(polylineSpy).toHaveBeenCalledTimes(2);

      cleanup();
      polylineSpy.mockClear();
      clearRouteCache();

      // 3. When OSRM routing is unavailable, never draw a fake straight-line polyline
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({}) })
      );
      vi.mocked(matchService.getMatchDetail).mockResolvedValueOnce({
        ...verifiedMatchDetail,
        match_id: 92,
        handover: undefined,
        status: "suggested",
      });
      vi.mocked(itemService.getItem).mockResolvedValueOnce({
        id: 11,
        owner_id: 1,
        report_type: "lost",
        item_name: "Black Bag",
        description: "Lost at Vignan",
        identifying_features: {},
        has_image: false,
        has_private_verification: false,
        reported_at: "2026-12-28T08:00:00Z",
        status: "active",
        created_at: "2026-12-28T08:00:00Z",
        updated_at: "2026-12-28T08:00:00Z",
      });

      render(
        <MemoryRouter initialEntries={["/matches/92"]}>
          <Routes>
            <Route path="/matches/:matchId" element={<MatchDetailsPage />} />
          </Routes>
        </MemoryRouter>
      );

      await waitFor(() => {
        expect(screen.getByTestId("route-summary-lost_to_found")).toHaveTextContent(
          /unavailable/i
        );
        expect(screen.getByText(/Approx\. 31\.4 km apart/i)).toBeInTheDocument();
      });
      expect(polylineSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      mapSpy.mockRestore();
      tileLayerSpy.mockRestore();
      markerSpy.mockRestore();
      polylineSpy.mockRestore();
    }
  });

  it("geocodes Recovery Point with invalid (0,12) coords using OpenStreetMap, handles failed geocoding, and lets Admin Edit Location with LocationAutocompleteInput", async () => {
    const user = userEvent.setup();
    clearRouteCache();

    const mockMap = {
      setView: vi.fn(),
      panTo: vi.fn(),
      getZoom: vi.fn(() => 4),
      on: vi.fn(),
      remove: vi.fn(),
      fitBounds: vi.fn(),
    };
    const mockMarker = {
      addTo: vi.fn(),
      setLatLng: vi.fn(),
      on: vi.fn(),
      remove: vi.fn(),
      bindPopup: vi.fn(),
      getLatLng: vi.fn(() => ({ lat: 16.231547, lng: 80.552612 })),
    };
    mockMarker.addTo.mockReturnValue(mockMarker);

    const mapSpy = vi.spyOn(L, "map").mockReturnValue(mockMap as unknown as L.Map);
    const tileLayerSpy = vi
      .spyOn(L, "tileLayer")
      .mockReturnValue({ addTo: vi.fn() } as unknown as L.TileLayer);
    const markerSpy = vi
      .spyOn(L, "marker")
      .mockReturnValue(mockMarker as unknown as L.Marker);

    try {
      // 1. Public unauthenticated user views Recovery Point #1 with legacy (0, 12) coords
      //    Geocoding finds real OpenStreetMap coordinates and displays map; NO Edit Location button for public user
      vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation(async (url: string) => {
          if (url.includes("main%20gate") || url.includes("vignan%20university%2C")) {
            return { ok: true, json: async () => [] };
          }
          if (url.includes("vignan%20university")) {
            return {
              ok: true,
              json: async () => [
                {
                  place_id: 501,
                  name: "Vignan Group Of Institutions",
                  display_name:
                    "Vignan Group Of Institutions, Vadlamudi, Guntur, Andhra Pradesh, India",
                  lat: "16.2315471",
                  lon: "80.5526116",
                },
              ],
            };
          }
          return { ok: true, json: async () => [] };
        })
      );

      const legacyPoint = {
        id: 1,
        name: "vignan university",
        description: null,
        location: "main gate , vadlmudi",
        landmark: "beside bishmallah",
        latitude: 0.0,
        longitude: 12.0,
        qr_code_path: null,
        qr_destination_url: "https://20.204.225.166.nip.io/recovery-points/1",
        is_active: true,
        is_synthetic_demo: true,
        created_at: "2026-12-28T07:28:18Z",
      };
      vi.mocked(recoveryPointService.getById).mockResolvedValueOnce(legacyPoint);

      render(
        <MemoryRouter initialEntries={["/recovery-points/1"]}>
          <AuthProvider>
            <Routes>
              <Route
                path="/recovery-points/:pointId"
                element={<RecoveryPointDetailPage />}
              />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      );

      await waitFor(() => {
        expect(screen.getByTestId("location-map-container")).toBeInTheDocument();
        expect(
          screen.getByText(/Geocoded from OpenStreetMap/i)
        ).toBeInTheDocument();
        expect(screen.getAllByText(/16\.2315, 80\.5526/i).length).toBeGreaterThanOrEqual(
          1
        );
      });
      expect(
        screen.queryByRole("button", { name: /Edit Location/i })
      ).not.toBeInTheDocument();

      cleanup();
      clearRouteCache();

      // 2. When OpenStreetMap geocoding returns NO results -> clear message & no fabricated map pin
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({ ok: true, json: async () => [] })
      );
      vi.mocked(recoveryPointService.getById).mockResolvedValueOnce({
        ...legacyPoint,
        id: 2,
        name: "Unknown Unlisted Spot",
        location: "Nowhere Alley",
      });

      render(
        <MemoryRouter initialEntries={["/recovery-points/2"]}>
          <AuthProvider>
            <Routes>
              <Route
                path="/recovery-points/:pointId"
                element={<RecoveryPointDetailPage />}
              />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      );

      await waitFor(() => {
        expect(
          screen.getByText(/No matching location was returned by OpenStreetMap/i)
        ).toBeInTheDocument();
        expect(screen.getByText(/Map Coordinates Not Provided/i)).toBeInTheDocument();
      });

      cleanup();
      clearRouteCache();

      // 3. Authorized Admin opens /recovery-points/1 -> clicks Edit Location, uses LocationAutocompleteInput, saves corrected coords
      sessionStorage.setItem(
        "findit_user",
        JSON.stringify({
          id: 1,
          full_name: "Admin Coordinator",
          email: "admin@example.com",
          role: "admin",
          is_active: true,
          created_at: "2026-12-27T08:00:00Z",
        })
      );
      vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation(async (url: string) => {
          if (url.includes("Vadlamudi")) {
            return {
              ok: true,
              json: async () => [
                {
                  place_id: 601,
                  name: "Vignan University Main Gate",
                  display_name:
                    "Vignan University Main Gate, Vadlamudi, Guntur, Andhra Pradesh, India",
                  lat: "16.233400",
                  lon: "80.550900",
                },
              ],
            };
          }
          return { ok: true, json: async () => [] };
        })
      );

      vi.mocked(recoveryPointService.getById).mockResolvedValueOnce(legacyPoint);
      vi.mocked(recoveryPointService.listHandoverContexts).mockResolvedValueOnce([]);
      vi.mocked(recoveryPointService.update).mockResolvedValueOnce({
        ...legacyPoint,
        location: "Vignan University Main Gate, Vadlamudi, Guntur, Andhra Pradesh, India",
        latitude: 16.2334,
        longitude: 80.5509,
      });

      render(
        <MemoryRouter initialEntries={["/recovery-points/1"]}>
          <AuthProvider>
            <Routes>
              <Route
                path="/recovery-points/:pointId"
                element={<RecoveryPointDetailPage />}
              />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      );

      const editBtn = await screen.findByRole("button", { name: /Edit Location/i });
      await user.click(editBtn);

      const locInput = screen.getByLabelText(/Recovery point location/i);
      await user.clear(locInput);
      await user.type(locInput, "Vadlamudi");
      await waitFor(
        () => {
          expect(
            screen.getByRole("option", { name: /Vignan University Main Gate/i })
          ).toBeInTheDocument();
        },
        { timeout: 2000 }
      );
      await user.click(
        screen.getByRole("option", { name: /Vignan University Main Gate/i })
      );

      await user.click(screen.getByRole("button", { name: /Save Location/i }));

      await waitFor(() => {
        expect(recoveryPointService.update).toHaveBeenCalledWith(
          1,
          expect.objectContaining({
            location:
              "Vignan University Main Gate, Vadlamudi, Guntur, Andhra Pradesh, India",
            latitude: 16.2334,
            longitude: 80.5509,
          })
        );
        expect(
          screen.getByText(/Coordinates: 16\.2334, 80\.5509/i)
        ).toBeInTheDocument();
        expect(screen.getByTestId("location-map-container")).toBeInTheDocument();
      });
    } finally {
      vi.unstubAllGlobals();
      mapSpy.mockRestore();
      tileLayerSpy.mockRestore();
      markerSpy.mockRestore();
    }
  });

  it("displays eligible Recovery Points with map previews for Match #4, explains unavailable (0,12) point, never silently selects default, and submits explicit selection", async () => {
    const user = userEvent.setup();
    clearRouteCache();

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => [] })
    );

    const invalidPoint = {
      id: 1,
      name: "vignan university",
      location: "main gate , vadlmudi",
      landmark: "beside bishmallah",
      latitude: 0.0,
      longitude: 12.0,
      is_active: true,
      is_synthetic_demo: true,
      has_valid_coordinates: false,
      selection_status: "invalid_coordinates",
      unavailable_reason:
        "Invalid saved coordinates (0, 12). Accidental defaults like (0, 0) or (0, 12) must be corrected by an administrator before participants can select this handover point.",
      created_at: "2026-12-28T07:28:18Z",
    };
    const validPoint = {
      id: 2,
      name: "Vijayawada Bus Stand Desk",
      location: "PNBS Main Terminal, Vijayawada",
      landmark: "Platform 1 Enquiry",
      latitude: 16.5089,
      longitude: 80.6156,
      is_active: true,
      is_synthetic_demo: false,
      has_valid_coordinates: true,
      selection_status: "eligible",
      unavailable_reason: null,
      created_at: "2026-12-28T08:00:00Z",
    };

    const match4Ctx = {
      match_id: 4,
      lost_item_id: 4,
      lost_item_name: "bag",
      found_item_id: 3,
      found_item_name: "bag",
      match_status: "suggested",
      overall_score: 0.81,
      user_role: "owner",
      lost_location: {
        location_name: "lalapet",
        approximate_latitude: 16.29055,
        approximate_longitude: 80.45063,
        is_approximate: false,
      },
      found_location: {
        location_name: "Vijayawada Bus Stand",
        approximate_latitude: 16.508,
        approximate_longitude: 80.615,
        is_approximate: true,
      },
      selected_recovery_point: null,
      proposed_by_role: null,
      owner_agreed: false,
      finder_agreed: false,
      mutually_agreed: false,
      handover_status: "not_selected",
      owner_participant: {
        role: "owner",
        role_label: "Item Owner",
        display_name: "chandrika",
        responsibility: "Receives the item at the agreed handover location",
        point_agreed: false,
        handover_confirmed: false,
      },
      finder_participant: {
        role: "finder",
        role_label: "Finder",
        display_name: "prasnna",
        responsibility: "Brings the found item to the agreed handover location",
        point_agreed: false,
        handover_confirmed: false,
      },
      owner_handover_confirmed: false,
      finder_handover_confirmed: false,
      handover_completed: false,
    };

    try {
      vi.mocked(recoveryPointService.list).mockReset();
      vi.mocked(recoveryPointService.listHandoverContexts).mockReset();
      vi.mocked(recoveryPointService.selectHandoverPoint).mockReset();
      vi.mocked(recoveryPointService.list).mockResolvedValueOnce([
        invalidPoint,
        validPoint,
      ]);
      vi.mocked(recoveryPointService.listHandoverContexts).mockResolvedValueOnce([
        match4Ctx,
      ]);
      vi.mocked(recoveryPointService.selectHandoverPoint).mockResolvedValueOnce({
        ...match4Ctx,
        selected_recovery_point: validPoint,
        proposed_by_role: "owner",
        owner_agreed: true,
        handover_status: "proposed",
        owner_participant: {
          ...match4Ctx.owner_participant,
          point_agreed: true,
        },
      });

      render(
        <MemoryRouter initialEntries={["/recovery-points?matchId=4"]}>
          <AuthProvider>
            <RecoveryPointsPage />
          </AuthProvider>
        </MemoryRouter>
      );

      await waitFor(() => {
        expect(
          screen.getByText(/Choose Safe Handover Point for Match #4/i)
        ).toBeInTheDocument();
        expect(
          screen.getByTestId("selectable-recovery-point-2")
        ).toBeInTheDocument();
        expect(
          screen.getByTestId("handover-point-preview-map-2")
        ).toBeInTheDocument();
        expect(
          screen.getByText(/Unavailable Recovery Points \(1\)/i)
        ).toBeInTheDocument();
        expect(
          screen.getAllByText(/Invalid saved coordinates \(0, 12\)/i).length
        ).toBeGreaterThanOrEqual(1);
      });

      // Invalid point must NOT be selectable
      expect(
        screen.queryByTestId("selectable-recovery-point-1")
      ).not.toBeInTheDocument();

      // Must NOT silently pre-select any default point
      const proposeBtn = screen.getByRole("button", {
        name: /Propose \/ Select Handover Point/i,
      });
      expect(proposeBtn).toBeDisabled();

      // Select eligible point #2 via its card button, then submit proposal
      await user.click(screen.getByRole("button", { name: /Select Point/i }));
      expect(proposeBtn).toBeEnabled();
      await user.click(proposeBtn);

      await waitFor(() => {
        expect(recoveryPointService.selectHandoverPoint).toHaveBeenCalledWith(
          4,
          2
        );
        expect(
          screen.getByText(/Proposed 'Vijayawada Bus Stand Desk' as the safe handover point/i)
        ).toBeInTheDocument();
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("allows participants to suggest a custom handover location via autocomplete and counterparty to accept it", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [
          {
            place_id: 7771,
            display_name: "Tenali Railway Station, Tenali, Guntur District, Andhra Pradesh, India",
            lat: "16.2428",
            lon: "80.6400",
            name: "Tenali Railway Station",
          },
        ],
      })
    );

    const baseMatch4 = {
      match_id: 4,
      lost_item_id: 7,
      lost_item_name: "Laptop Backpack",
      found_item_id: 8,
      found_item_name: "Dark Backpack",
      match_status: "verified",
      overall_score: 0.84,
      user_role: "owner",
      lost_location: {
        location_name: "Vignan University, Vadlamudi",
        approximate_latitude: 16.2334,
        approximate_longitude: 80.5509,
        is_approximate: false,
      },
      found_location: {
        location_name: "Tenali Bus Stand",
        approximate_latitude: 16.243,
        approximate_longitude: 80.641,
        is_approximate: true,
      },
      selected_recovery_point: null,
      handover_location_source: null,
      custom_handover_proposal: null,
      proposed_by_role: null,
      owner_agreed: false,
      finder_agreed: false,
      mutually_agreed: false,
      handover_status: "not_selected",
      owner_participant: {
        role: "owner",
        role_label: "Item Owner",
        display_name: "Owner Demo",
        responsibility: "Receives the item at the agreed handover location",
        point_agreed: false,
        handover_confirmed: false,
      },
      finder_participant: {
        role: "finder",
        role_label: "Finder",
        display_name: "Finder Demo",
        responsibility: "Brings the found item to the agreed handover location",
        point_agreed: false,
        handover_confirmed: false,
      },
      owner_handover_confirmed: false,
      finder_handover_confirmed: false,
      handover_completed: false,
    };

    const pendingCustomCtx = {
      ...baseMatch4,
      handover_location_source: "participant_proposed",
      proposed_by_role: "owner",
      owner_agreed: true,
      finder_agreed: false,
      mutually_agreed: false,
      handover_status: "proposed",
      custom_handover_proposal: {
        place_name: "Tenali Railway Station",
        address: "Tenali Railway Station, Tenali, Guntur District, Andhra Pradesh, India",
        landmark: "Main Entrance",
        latitude: 16.2428,
        longitude: 80.64,
        google_maps_url: "https://www.google.com/maps/dir/?api=1&destination=16.2428,80.64",
        status: "pending",
        proposed_by_role: "owner",
        rejected_by_role: null,
        rejection_reason: null,
        is_participant_proposed: true,
      },
      owner_participant: { ...baseMatch4.owner_participant, point_agreed: true },
    };

    try {
      vi.mocked(recoveryPointService.list).mockReset();
      vi.mocked(recoveryPointService.listHandoverContexts).mockReset();
      vi.mocked(recoveryPointService.proposeLocation).mockReset();
      vi.mocked(recoveryPointService.respondLocationProposal).mockReset();

      vi.mocked(recoveryPointService.list).mockResolvedValueOnce([]);
      vi.mocked(recoveryPointService.listHandoverContexts).mockResolvedValueOnce([baseMatch4]);
      vi.mocked(recoveryPointService.proposeLocation).mockResolvedValueOnce(pendingCustomCtx);

      render(
        <MemoryRouter initialEntries={["/recovery-points?matchId=4"]}>
          <AuthProvider>
            <RecoveryPointsPage />
          </AuthProvider>
        </MemoryRouter>
      );

      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: /Suggest New Handover Location/i })
        ).toBeInTheDocument();
      });

      await user.click(
        screen.getByRole("button", { name: /Suggest New Handover Location/i })
      );

      const addrSearch = screen.getByLabelText("Suggested handover address search");
      await user.type(addrSearch, "Tenali");
      await waitFor(() => {
        expect(
          screen.getByRole("option", { name: /Tenali Railway Station/i })
        ).toBeInTheDocument();
      });
      await user.click(
        screen.getByRole("option", { name: /Tenali Railway Station/i })
      );

      await waitFor(() => {
        expect(screen.getByLabelText("Suggested handover latitude")).toHaveValue(16.2428);
        expect(screen.getByLabelText("Suggested handover longitude")).toHaveValue(80.64);
        expect(screen.getByTestId("participant-proposal-preview")).toBeInTheDocument();
      });

      await user.type(
        screen.getByLabelText("Suggested handover landmark"),
        "Main Entrance"
      );
      await user.click(
        screen.getByRole("button", { name: /Propose Handover Location/i })
      );

      await waitFor(() => {
        expect(recoveryPointService.proposeLocation).toHaveBeenCalledWith(4, {
          place_name: "Tenali Railway Station",
          address: "Tenali Railway Station, Tenali, Guntur District, Andhra Pradesh, India",
          landmark: "Main Entrance",
          latitude: 16.2428,
          longitude: 80.64,
        });
        expect(
          screen.getByText(/Participant-Proposed Location • Match #4 Only/i)
        ).toBeInTheDocument();
      });

      // Finder view: counterparty accepts pending participant proposal -> mutually confirmed + Private QR
      cleanup();
      const finderPendingCtx = {
        ...pendingCustomCtx,
        user_role: "finder",
      };
      const acceptedCtx = {
        ...finderPendingCtx,
        finder_agreed: true,
        mutually_agreed: true,
        handover_status: "ready_for_handover",
        custom_handover_proposal: {
          ...pendingCustomCtx.custom_handover_proposal,
          status: "accepted",
        },
        finder_participant: { ...baseMatch4.finder_participant, point_agreed: true },
      };

      vi.mocked(recoveryPointService.list).mockResolvedValueOnce([]);
      vi.mocked(recoveryPointService.listHandoverContexts).mockResolvedValueOnce([
        finderPendingCtx,
      ]);
      vi.mocked(recoveryPointService.respondLocationProposal).mockResolvedValueOnce(
        acceptedCtx
      );

      render(
        <MemoryRouter initialEntries={["/recovery-points?matchId=4"]}>
          <AuthProvider>
            <RecoveryPointsPage />
          </AuthProvider>
        </MemoryRouter>
      );

      await waitFor(() => {
        expect(
          screen.getAllByRole("button", { name: /Accept Proposed Location/i }).length
        ).toBeGreaterThanOrEqual(1);
      });

      await user.click(
        screen.getAllByRole("button", { name: /Accept Proposed Location/i })[0]
      );

      await waitFor(() => {
        expect(recoveryPointService.respondLocationProposal).toHaveBeenCalledWith(
          4,
          "accept",
          undefined
        );
        expect(
          screen.getAllByText(/Handover Location Confirmed/i).length
        ).toBeGreaterThanOrEqual(1);
        expect(
          screen.getByText(/Private Match Handover Pass QR \(Match #4 Only\)/i)
        ).toBeInTheDocument();
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rejects cross-city Hyderabad school mismatch for Vignan Vadlamudi, detects ambiguity, and requires admin confirmation before saving", async () => {
    const user = userEvent.setup();
    clearRecoveryPointGeocodeCache();

    try {
      // 1. Cross-city Hyderabad result only -> must be REJECTED (never return 17.3852, 78.5289)
      vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation(async (url: string) => {
          if (url.includes("vignan") && !url.includes("Guntur") && !url.includes("viewbox")) {
            return {
              ok: true,
              json: async () => [
                {
                  place_id: 9001,
                  name: "Vignan Jyothi High School",
                  display_name: "Vignan Jyothi High School, Hyderabad, Telangana, India",
                  lat: "17.3852326",
                  lon: "78.5288541",
                  category: "amenity",
                  type: "school",
                  address: { city: "Hyderabad", state: "Telangana", country: "India" },
                },
              ],
            };
          }
          return { ok: true, json: async () => [] };
        })
      );

      const rejectedRes = await resolveRecoveryPointLocation({
        id: 1,
        name: "vignan university",
        location: "main gate , vadlmudi",
        latitude: 0,
        longitude: 12,
      });
      expect(rejectedRes.status).toBe("not_found");
      expect(rejectedRes.latitude).toBeNull();
      expect(rejectedRes.longitude).toBeNull();
      expect(rejectedRes.message).toMatch(/different city|unrelated institution/i);

      // 2. With locality anchor resolved (Vadlamudi -> Chebrolu, Guntur, AP), resolves Vignan Group Of Institutions (16.2315, 80.5526)
      clearRecoveryPointGeocodeCache();
      vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation(async (url: string) => {
          if (url.includes("q=Vadlamudi") || url.includes("q=vadlamudi")) {
            return {
              ok: true,
              json: async () => [
                {
                  place_id: 1001,
                  name: "Vadlamudi",
                  display_name: "Vadlamudi, Chebrolu, Guntur, Andhra Pradesh, 522213, India",
                  lat: "16.2246056",
                  lon: "80.5589246",
                  address: {
                    village: "Vadlamudi",
                    county: "Chebrolu",
                    state_district: "Guntur",
                    state: "Andhra Pradesh",
                    country: "India",
                  },
                },
              ],
            };
          }
          if (url.includes("viewbox=") || url.includes("Guntur")) {
            return {
              ok: true,
              json: async () => [
                {
                  place_id: 249778508,
                  name: "Vignan Group Of Institutions",
                  display_name:
                    "Vignan Group Of Institutions, Tenali - Narakoduru Road, Narakoduru, Chebrolu, Guntur, Andhra Pradesh, 522213, India",
                  lat: "16.2315471",
                  lon: "80.5526116",
                  category: "amenity",
                  type: "university",
                  address: {
                    amenity: "Vignan Group Of Institutions",
                    county: "Chebrolu",
                    state_district: "Guntur",
                    state: "Andhra Pradesh",
                    country: "India",
                  },
                },
              ],
            };
          }
          return { ok: true, json: async () => [] };
        })
      );

      const resolvedGuntur = await resolveRecoveryPointLocation({
        id: 1,
        name: "vignan university",
        location: "main gate , vadlmudi",
        latitude: 0,
        longitude: 12,
      });
      expect(resolvedGuntur.status).toBe("geocoded");
      expect(resolvedGuntur.latitude).toBeCloseTo(16.2315471, 5);
      expect(resolvedGuntur.longitude).toBeCloseTo(80.5526116, 5);
      expect(resolvedGuntur.requiresAdminConfirmation).toBe(true);

      // 3. Admin confirmation required on RecoveryPointDetailPage before updating RP #1
      sessionStorage.setItem(
        "findit_user",
        JSON.stringify({
          id: 1,
          full_name: "Admin Coordinator",
          email: "admin@example.com",
          role: "admin",
          is_active: true,
          created_at: "2026-12-27T08:00:00Z",
        })
      );

      const legacyRp1 = {
        id: 1,
        name: "vignan university",
        description: null,
        location: "main gate , vadlmudi",
        landmark: "beside bishmallah",
        latitude: 0.0,
        longitude: 12.0,
        qr_code_path: null,
        qr_destination_url: "https://20.204.225.166.nip.io/recovery-points/1",
        is_active: true,
        is_synthetic_demo: true,
        created_at: "2026-12-28T07:28:18Z",
      };
      vi.mocked(recoveryPointService.getById).mockResolvedValueOnce(legacyRp1);
      vi.mocked(recoveryPointService.listHandoverContexts).mockResolvedValueOnce([]);
      vi.mocked(recoveryPointService.update).mockResolvedValueOnce({
        ...legacyRp1,
        latitude: 16.231547,
        longitude: 80.552612,
      });

      render(
        <MemoryRouter initialEntries={["/recovery-points/1"]}>
          <AuthProvider>
            <Routes>
              <Route path="/recovery-points/:pointId" element={<RecoveryPointDetailPage />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      );

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /Edit Location/i })).toBeInTheDocument();
        expect(screen.getAllByText(/16\.2315, 80\.5526/i).length).toBeGreaterThanOrEqual(1);
      });

      await user.click(screen.getByRole("button", { name: /Edit Location/i }));
      const saveBtn = screen.getByRole("button", { name: /Save Location/i });
      // Must NOT allow saving unconfirmed auto-geocoded coordinates
      expect(saveBtn).toBeDisabled();
      expect(recoveryPointService.update).not.toHaveBeenCalled();

      await user.click(
        screen.getByLabelText(/I confirm that the selected address and map pin accurately match/i)
      );
      expect(saveBtn).toBeEnabled();
      await user.click(saveBtn);

      await waitFor(() => {
        expect(recoveryPointService.update).toHaveBeenCalledWith(1, {
          name: "vignan university",
          location: "main gate , vadlmudi",
          landmark: "beside bishmallah",
          latitude: 16.231547,
          longitude: 80.552612,
        });
      });
    } finally {
      sessionStorage.clear();
      vi.unstubAllGlobals();
    }
  });
});
