import { apiClient, rootApi } from "./api";
import type { HealthResponse, TokenResponse, User } from "../types";

export const authService = {
  async getHealth(): Promise<HealthResponse> {
    const res = await rootApi.get<HealthResponse>("/health");
    return res.data;
  },

  async register(payload: {
    full_name: string;
    email: string;
    password: string;
    phone_number?: string;
  }): Promise<User> {
    const res = await apiClient.post<User>("/auth/register", payload);
    return res.data;
  },

  async login(payload: { email: string; password: string }): Promise<TokenResponse> {
    const res = await apiClient.post<TokenResponse>("/auth/login", payload);
    return res.data;
  },

  async me(): Promise<User> {
    const res = await apiClient.get<User>("/auth/me");
    return res.data;
  },

  async logout(): Promise<{ message: string }> {
    const res = await apiClient.post<{ message: string }>("/auth/logout");
    return res.data;
  },

  async updateProfile(payload: {
    full_name?: string;
    phone_number?: string;
  }): Promise<User> {
    const res = await apiClient.put<User>("/users/me", payload);
    return res.data;
  },
};
