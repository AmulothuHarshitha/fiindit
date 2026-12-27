import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../context/AuthContext";
import { AppRoutes } from "../App";
import { LandingPage } from "../pages/LandingPage";
import { AppLayout } from "../components/layout/AppLayout";
import { notificationService } from "../services/notificationService";
import { tokenStorage } from "../utils/storage";

vi.mock("../services/notificationService", () => ({
  notificationService: {
    unreadCount: vi.fn().mockResolvedValue({ unread_count: 2 }),
    list: vi.fn().mockResolvedValue({ items: [], unread_count: 2 }),
    markRead: vi.fn(),
    markAllRead: vi.fn(),
  },
}));

vi.mock("../services/authService", () => ({
  authService: {
    me: vi.fn().mockResolvedValue({
      id: 1,
      full_name: "Rahul Demo",
      email: "rahul@example.com",
      role: "user",
      is_active: true,
      created_at: "2026-10-15T09:00:00Z",
      updated_at: "2026-10-15T09:00:00Z",
    }),
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    getHealth: vi.fn(),
    updateProfile: vi.fn(),
  },
}));

describe("LandingPage, ProtectedRoute, and Responsive Navigation", () => {
  it("renders landing page hero, CTAs, and 3-step recovery process", () => {
    render(
      <AuthProvider>
        <MemoryRouter>
          <LandingPage />
        </MemoryRouter>
      </AuthProvider>
    );

    expect(
      screen.getByText("Your Lost Belongings Deserve to Be Found.")
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Report Lost Item/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Report Found Item/i })).toBeInTheDocument();
    expect(screen.getByText(/1\. Report/i)).toBeInTheDocument();
    expect(screen.getByText(/2\. Match/i)).toBeInTheDocument();
    expect(screen.getByText(/3\. Recover/i)).toBeInTheDocument();
    expect(screen.queryByText(/Journey Reconstruction/i)).not.toBeInTheDocument();
  });

  it("redirects unauthenticated users from protected routes to /login", () => {
    render(
      <AuthProvider>
        <MemoryRouter initialEntries={["/dashboard"]}>
          <AppRoutes />
        </MemoryRouter>
      </AuthProvider>
    );

    expect(screen.getByText(/Welcome Back!/i)).toBeInTheDocument();
  });

  it("toggles mobile navigation drawer and shows unread badge", async () => {
    const user = userEvent.setup();
    tokenStorage.setToken("jwt-demo-token");
    tokenStorage.setUserJson(
      JSON.stringify({
        id: 1,
        full_name: "Rahul Demo",
        email: "rahul@example.com",
        role: "user",
        is_active: true,
        created_at: "2026-10-15T09:00:00Z",
        updated_at: "2026-10-15T09:00:00Z",
      })
    );

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={["/dashboard"]}>
          <AppLayout />
        </MemoryRouter>
      </AuthProvider>
    );

    expect(notificationService.unreadCount).toHaveBeenCalled();
    expect(
      screen.queryByRole("link", { name: /Journey Reconstruction/i })
    ).not.toBeInTheDocument();
    expect(screen.getByText(/Lost\? Not for long!/i)).toBeInTheDocument();
    expect(screen.getByText(/Safe .* Secure .* Private/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Chat$/i })).toHaveAttribute("href", "/chat");
    expect(screen.getByRole("link", { name: /Help & Support/i })).toHaveAttribute("href", "/help");
    expect(screen.getByRole("link", { name: /^Settings$/i })).toHaveAttribute("href", "/profile");
    const openBtn = screen.getByRole("button", { name: /Open navigation/i });
    await user.click(openBtn);
    expect(screen.getByRole("button", { name: /Close navigation/i })).toBeInTheDocument();
  });
});
