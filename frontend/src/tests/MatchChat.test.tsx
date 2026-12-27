import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MatchChatPage } from "../pages/MatchChatPage";
import { NotificationsPage } from "../pages/NotificationsPage";
import { chatService } from "../services/chatService";
import { notificationService } from "../services/notificationService";

vi.mock("../services/chatService", () => ({
  chatService: {
    getUnreadCount: vi.fn().mockResolvedValue({ unread_count: 0, by_match: {} }),
    getConversation: vi.fn(),
    sendMessage: vi.fn(),
    markRead: vi.fn().mockResolvedValue({ match_id: 50, marked_read: 0 }),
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

describe("Private Owner-Finder Match Chat and Location Coordination", () => {
  afterEach(() => {
    cleanup();
  });

  it("loads chat history, sends text and quick messages, and enforces explicit GPS consent", async () => {
    const user = userEvent.setup();
    const getCurrentPosition = vi.fn((ok) =>
      ok({
        coords: { latitude: 16.2339, longitude: 80.5515 },
      })
    );
    Object.defineProperty(navigator, "geolocation", {
      value: { getCurrentPosition },
      configurable: true,
    });

    const initialConv = {
      conversation_id: 1,
      match_id: 50,
      lost_item_id: 10,
      lost_item_name: "Black Laptop Bag",
      found_item_id: 20,
      found_item_name: "Dark Backpack",
      user_role: "owner",
      owner_name: "Rahul Demo",
      finder_name: "Priya Demo",
      unread_count: 1,
      recovery_point: {
        id: 4,
        name: "Vignan Main Gate Desk (DEMO DATA)",
        location: "Main Gate Lobby",
        landmark: "Beside Security Cabin",
        latitude: 16.2334,
        longitude: 80.5509,
        google_maps_url: "https://www.google.com/maps/dir/?api=1&destination=16.2334,80.5509",
        mutually_agreed: true,
      },
      messages: [
        {
          id: 101,
          conversation_id: 1,
          match_id: 50,
          sender_id: 2,
          sender_name: "Priya Demo",
          sender_role: "finder",
          is_own_message: false,
          message_type: "text" as const,
          content: "I found your bag near the bus stop.",
          is_read: false,
          created_at: "2026-12-27T10:00:00Z",
        },
      ],
      created_at: "2026-12-27T09:50:00Z",
      updated_at: "2026-12-27T10:00:00Z",
    };

    const quickReplyMsg = {
      id: 102,
      conversation_id: 1,
      match_id: 50,
      sender_id: 1,
      sender_name: "Rahul Demo",
      sender_role: "owner",
      is_own_message: true,
      message_type: "text" as const,
      content: "I have arrived.",
      is_read: false,
      created_at: "2026-12-27T10:05:00Z",
    };

    const gpsMsg = {
      id: 103,
      conversation_id: 1,
      match_id: 50,
      sender_id: 1,
      sender_name: "Rahul Demo",
      sender_role: "owner",
      is_own_message: true,
      message_type: "location" as const,
      content: "Shared current GPS location: Security Gate.",
      shared_latitude: 16.2339,
      shared_longitude: 80.5515,
      shared_location_label: "Security Gate",
      location_source: "gps_explicit" as const,
      google_maps_url: "https://www.google.com/maps/dir/?api=1&destination=16.2339,80.5515",
      is_read: false,
      created_at: "2026-12-27T10:06:00Z",
    };

    vi.mocked(chatService.getConversation)
      .mockResolvedValueOnce(initialConv)
      .mockResolvedValueOnce({
        ...initialConv,
        unread_count: 0,
        messages: [...initialConv.messages, quickReplyMsg],
      })
      .mockResolvedValueOnce({
        ...initialConv,
        unread_count: 0,
        messages: [...initialConv.messages, quickReplyMsg, gpsMsg],
      });

    vi.mocked(chatService.sendMessage)
      .mockResolvedValueOnce(quickReplyMsg)
      .mockResolvedValueOnce(gpsMsg);

    render(
      <MemoryRouter initialEntries={["/matches/50/chat"]}>
        <Routes>
          <Route path="/matches/:matchId/chat" element={<MatchChatPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Private Handover Chat — Match #50/i)).toBeInTheDocument();
      expect(screen.getByText("I found your bag near the bus stop.")).toBeInTheDocument();
    });

    // Marks unread incoming messages read automatically, and NEVER requests GPS automatically
    expect(chatService.markRead).toHaveBeenCalledWith(50);
    expect(getCurrentPosition).not.toHaveBeenCalled();

    // Quick message click sends immediately
    await user.click(screen.getByRole("button", { name: "I have arrived." }));
    await waitFor(() => {
      expect(chatService.sendMessage).toHaveBeenCalledWith(50, {
        message_type: "text",
        content: "I have arrived.",
      });
      expect(screen.getAllByText("I have arrived.").length).toBeGreaterThanOrEqual(2);
    });

    // Open explicit location sharing panel -> still no automatic GPS request
    await user.click(screen.getByRole("button", { name: /Share Location/i }));
    expect(getCurrentPosition).not.toHaveBeenCalled();

    // Click Use My Current GPS Location -> staged GPS, confirm button still disabled until consent checked
    await user.click(screen.getByRole("button", { name: /Use My Current GPS Location/i }));
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);

    const confirmBtn = screen.getByRole("button", { name: /Confirm & Share Location/i });
    expect(confirmBtn).toBeDisabled();

    await user.type(screen.getByLabelText(/Nearby landmark label/i), "Security Gate");
    await user.click(screen.getByRole("checkbox"));
    expect(confirmBtn).toBeEnabled();

    await user.click(confirmBtn);
    await waitFor(() => {
      expect(chatService.sendMessage).toHaveBeenCalledWith(
        50,
        expect.objectContaining({
          message_type: "location",
          latitude: 16.2339,
          longitude: 80.5515,
          location_label: "Security Gate",
          location_source: "gps_explicit",
          explicit_location_consent: true,
        })
      );
      expect(
        screen.getByRole("link", { name: /Open Shared Location in Google Maps/i })
      ).toHaveAttribute(
        "href",
        "https://www.google.com/maps/dir/?api=1&destination=16.2339,80.5515"
      );
    });
  });

  it("navigates from chat notification directly to the match conversation route", async () => {
    vi.mocked(notificationService.list).mockResolvedValueOnce({
      items: [
        {
          id: 77,
          user_id: 1,
          title: "New Message in Match #62",
          message: "Priya Demo (Finder) sent you a private handover message.",
          notification_type: "chat_message",
          related_match_id: 62,
          is_read: false,
          created_at: "2026-12-27T11:00:00Z",
        },
      ],
      unread_count: 1,
    });

    render(
      <MemoryRouter initialEntries={["/notifications"]}>
        <NotificationsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("New Message in Match #62")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /Open Match Chat/i })).toHaveAttribute(
        "href",
        "/matches/62/chat"
      );
    });
  });
});
