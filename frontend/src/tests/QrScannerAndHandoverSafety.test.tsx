import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HandoverCoordinationCard } from "../components/matches/HandoverCoordinationCard";
import { RecoveryPointsPage } from "../pages/RecoveryPointsPage";
import { recoveryPointService } from "../services/recoveryPointService";
import { parseAndValidateScannedRecoveryPointQr } from "../utils/qr";

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1, full_name: "Test User", email: "user@example.com", role: "user" },
    isAuthenticated: true,
    isLoading: false,
  }),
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
    listHandoverContexts: vi.fn().mockResolvedValue([]),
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

const LocationProbe = () => {
  const loc = useLocation();
  return <div data-testid="navigated-path">{loc.pathname}</div>;
};

describe("QR Camera Scanner & Handover Eligibility Safety", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("validates scanned QR URLs strictly against origin and supported recovery-point routes", () => {
    const ok = parseAndValidateScannedRecoveryPointQr("http://localhost:5173/recovery-points/1", {
      envPublicUrl: "http://localhost:5173",
      windowOrigin: "http://localhost:5173",
      isProd: false,
    });
    expect(ok.valid).toBe(true);
    expect(ok.pointId).toBe(1);
    expect(ok.routePath).toBe("/recovery-points/1");

    const wrongOrigin = parseAndValidateScannedRecoveryPointQr(
      "https://evil.example/recovery-points/1",
      {
        envPublicUrl: "http://localhost:5173",
        windowOrigin: "http://localhost:5173",
        isProd: false,
      }
    );
    expect(wrongOrigin.valid).toBe(false);
    expect(wrongOrigin.error).toMatch(/origin/i);

    const malformed = parseAndValidateScannedRecoveryPointQr("not-a-valid-url");
    expect(malformed.valid).toBe(false);
    expect(malformed.error).toMatch(/valid recovery point URL/i);

    const wrongRoute = parseAndValidateScannedRecoveryPointQr(
      "http://localhost:5173/matches/20",
      {
        envPublicUrl: "http://localhost:5173",
        windowOrigin: "http://localhost:5173",
        isProd: false,
      }
    );
    expect(wrongRoute.valid).toBe(false);
    expect(wrongRoute.error).toMatch(/Only Recovery Point desk QR codes/i);

    const xssScheme = parseAndValidateScannedRecoveryPointQr("javascript:alert(1)");
    expect(xssScheme.valid).toBe(false);

    const prodValid = parseAndValidateScannedRecoveryPointQr(
      "https://findit.example.com/recovery-points/3",
      {
        envPublicUrl: "https://findit.example.com",
        windowOrigin: "https://findit.example.com",
        isProd: true,
      }
    );
    expect(prodValid.valid).toBe(true);
    expect(prodValid.pointId).toBe(3);
  });

  it("does not request camera until Scan is clicked, requests rear camera, and stops tracks on close", async () => {
    const user = userEvent.setup();
    const stopMock = vi.fn();
    const getUserMediaMock = vi.fn().mockResolvedValue({
      getTracks: () => [{ stop: stopMock }],
    });
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: getUserMediaMock },
      configurable: true,
    });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);

    render(
      <MemoryRouter initialEntries={["/recovery-points"]}>
        <Routes>
          <Route path="/recovery-points" element={<RecoveryPointsPage />} />
          <Route path="/recovery-points/:pointId" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    );

    const scanBtn = await screen.findByRole("button", { name: /Scan Recovery Point QR/i });
    expect(getUserMediaMock).not.toHaveBeenCalled();

    await user.click(scanBtn);

    await waitFor(() => {
      expect(getUserMediaMock).toHaveBeenCalledWith({
        video: { facingMode: { ideal: "environment" } },
      });
    });
    expect(await screen.findByText(/Scanning for FindIt AI Recovery Point QR/i)).toBeInTheDocument();

    // Closing scanner immediately stops camera tracks
    await user.click(screen.getByRole("button", { name: /Close QR scanner/i }));
    expect(stopMock).toHaveBeenCalledTimes(1);
    expect(recoveryPointService.confirmHandover).not.toHaveBeenCalled();
  });

  it("handles permission denied and unavailable camera cleanly and supports manual URL navigation without auto-confirming", async () => {
    const user = userEvent.setup();

    // Case 1: Permission denied
    const deniedErr = Object.assign(new Error("Permission denied"), { name: "NotAllowedError" });
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: vi.fn().mockRejectedValue(deniedErr) },
      configurable: true,
    });

    render(
      <MemoryRouter initialEntries={["/recovery-points"]}>
        <Routes>
          <Route path="/recovery-points" element={<RecoveryPointsPage />} />
          <Route path="/recovery-points/:pointId" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    );

    await user.click(await screen.findByRole("button", { name: /Scan Recovery Point QR/i }));
    expect(await screen.findByText(/Camera permission was denied/i)).toBeInTheDocument();

    // Wrong origin rejected inline in manual fallback
    const urlInput = screen.getByLabelText(/Or Paste Recovery Point URL/i);
    await user.type(urlInput, "https://phishing.example/recovery-points/1");
    await user.click(screen.getByRole("button", { name: /Open Point/i }));
    expect(await screen.findByText(/does not match this FindIt AI application/i)).toBeInTheDocument();

    // Valid FindIt AI recovery-point URL navigates safely without confirming handover
    await user.clear(urlInput);
    await user.type(urlInput, `${window.location.origin}/recovery-points/1`);
    await user.click(screen.getByRole("button", { name: /Open Point/i }));

    expect(await screen.findByTestId("navigated-path")).toHaveTextContent("/recovery-points/1");
    expect(recoveryPointService.confirmHandover).not.toHaveBeenCalled();

    cleanup();

    // Case 2: Camera unavailable
    const notFoundErr = Object.assign(new Error("No camera"), { name: "NotFoundError" });
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: vi.fn().mockRejectedValue(notFoundErr) },
      configurable: true,
    });

    render(
      <MemoryRouter initialEntries={["/recovery-points"]}>
        <Routes>
          <Route path="/recovery-points" element={<RecoveryPointsPage />} />
        </Routes>
      </MemoryRouter>
    );
    await user.click(await screen.findByRole("button", { name: /Scan Recovery Point QR/i }));
    expect(await screen.findByText(/No usable camera was found/i)).toBeInTheDocument();
  });

  it("blocks physical handover confirmation UI for suggested/under_review matches and enables it for verified matches", () => {
    const baseData = {
      matchId: 21,
      pointId: null,
      pointName: "Campus Main Gate",
      pointLocation: "Vadlamudi",
      handoverLocationSource: "participant_proposed" as const,
      customHandoverProposal: {
        place_name: "Campus Main Gate",
        address: "Vadlamudi",
        latitude: 16.2334,
        longitude: 80.5509,
        status: "accepted" as const,
        is_participant_proposed: true,
      },
      mutuallyAgreed: true,
      handoverStatus: "ready_for_handover",
      matchStatus: "suggested",
      ownerHandoverConfirmed: false,
      finderHandoverConfirmed: false,
      handoverCompleted: false,
    };

    render(
      <MemoryRouter>
        <HandoverCoordinationCard
          data={baseData}
          userRole="owner"
          onConfirmHandover={vi.fn()}
        />
      </MemoryRouter>
    );

    expect(screen.queryByText(/Ownership Verification Required/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Verify Ownership/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Confirm Handover Completed/i })).toBeInTheDocument();

    cleanup();

    // Waiting state after one participant confirms prevents duplicate click
    render(
      <MemoryRouter>
        <HandoverCoordinationCard
          data={{
            ...baseData,
            handoverStatus: "partially_confirmed",
            ownerHandoverConfirmed: true,
            finderHandoverConfirmed: false,
          }}
          userRole="owner"
          onConfirmHandover={vi.fn()}
        />
      </MemoryRouter>
    );

    expect(
      screen.getByText(/Waiting for the other participant's confirmation\./i)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Confirm Handover Completed/i })
    ).not.toBeInTheDocument();

    cleanup();

    // Counterparty still sees Confirm Handover Completed until they confirm
    render(
      <MemoryRouter>
        <HandoverCoordinationCard
          data={{
            ...baseData,
            handoverStatus: "partially_confirmed",
            ownerHandoverConfirmed: true,
            finderHandoverConfirmed: false,
          }}
          userRole="finder"
          onConfirmHandover={vi.fn()}
        />
      </MemoryRouter>
    );

    expect(screen.getByRole("button", { name: /Confirm Handover Completed/i })).toBeInTheDocument();

    cleanup();

    // Completed state shows prominent Handover Completed status
    render(
      <MemoryRouter>
        <HandoverCoordinationCard
          data={{
            ...baseData,
            handoverStatus: "completed",
            ownerHandoverConfirmed: true,
            finderHandoverConfirmed: true,
            handoverCompleted: true,
          }}
          userRole="owner"
          onConfirmHandover={vi.fn()}
        />
      </MemoryRouter>
    );

    expect(screen.getAllByText(/Handover Completed/i).length).toBeGreaterThanOrEqual(1);
    expect(
      screen.queryByRole("button", { name: /Confirm Handover Completed/i })
    ).not.toBeInTheDocument();

    cleanup();

    for (const rejectedStatus of ["rejected", "manual_rejected"]) {
      render(
        <MemoryRouter>
          <HandoverCoordinationCard
            data={{ ...baseData, matchStatus: rejectedStatus }}
            userRole="owner"
            onConfirmHandover={vi.fn()}
          />
        </MemoryRouter>
      );

      expect(
        screen.queryByRole("button", { name: /Confirm Handover Completed/i })
      ).not.toBeInTheDocument();
      cleanup();
    }
  });
});
