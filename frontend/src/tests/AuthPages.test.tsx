import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../context/AuthContext";
import { LoginPage } from "../pages/LoginPage";
import { RegisterPage } from "../pages/RegisterPage";
import { authService } from "../services/authService";

vi.mock("../services/authService", () => ({
  authService: {
    login: vi.fn(),
    register: vi.fn(),
    me: vi.fn(),
    logout: vi.fn(),
    getHealth: vi.fn(),
    updateProfile: vi.fn(),
  },
}));

describe("LoginPage & RegisterPage", () => {
  it("submits valid login credentials and displays API errors safely", async () => {
    const user = userEvent.setup();
    vi.mocked(authService.login).mockRejectedValueOnce(new Error("Invalid email or password."));

    render(
      <AuthProvider>
        <MemoryRouter>
          <LoginPage />
        </MemoryRouter>
      </AuthProvider>
    );

    expect(screen.getByText("Welcome Back!")).toBeInTheDocument();
    expect(
      screen.getByText(/Your lost items are one step closer to home\./i)
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Create Account/i })).toHaveAttribute(
      "href",
      "/register"
    );

    await user.type(screen.getByLabelText(/Email address/i), "rahul@example.com");
    const passwordInput = screen.getByLabelText("Password");
    await user.type(passwordInput, "WrongPass1");
    await user.click(screen.getByRole("button", { name: /Show password/i }));
    expect(passwordInput).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("button", { name: /Sign In/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Invalid email or password.");
    });
  });

  it("validates password confirmation on registration", async () => {
    const user = userEvent.setup();
    render(
      <AuthProvider>
        <MemoryRouter>
          <RegisterPage />
        </MemoryRouter>
      </AuthProvider>
    );

    expect(screen.getByText("Join FindIt AI")).toBeInTheDocument();
    expect(
      screen.getByText(/Start your journey to recover lost belongings\./i)
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Sign In/i })).toHaveAttribute("href", "/login");

    await user.type(screen.getByLabelText(/Full name/i), "Priya Nair");
    await user.type(screen.getByLabelText(/Email address/i), "priya@example.com");
    await user.type(screen.getByLabelText(/^Password$/i), "StrongPass1");
    await user.type(screen.getByLabelText(/Confirm password/i), "Mismatch123");
    await user.click(screen.getByRole("button", { name: /Create Account/i }));

    await waitFor(() => {
      expect(screen.getByText(/Passwords do not match/i)).toBeInTheDocument();
    });
    expect(authService.register).not.toHaveBeenCalled();
  });
});
