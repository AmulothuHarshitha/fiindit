import { apiClient } from "./api";
import type {
  AdminDashboard,
  AdminLockedVerificationItem,
  AdminLockedVerificationReviewRequest,
  AdminLockedVerificationReviewResponse,
  Item,
  ItemStatus,
  PaginatedResponse,
  User,
} from "../types";

export const adminService = {
  async getDashboard(): Promise<AdminDashboard> {
    const res = await apiClient.get<AdminDashboard>("/admin/dashboard");
    return res.data;
  },

  async listItems(page = 1, page_size = 20): Promise<PaginatedResponse<Item>> {
    const res = await apiClient.get<PaginatedResponse<Item>>("/admin/items", {
      params: { page, page_size },
    });
    return res.data;
  },

  async listUsers(page = 1, page_size = 20): Promise<PaginatedResponse<User>> {
    const res = await apiClient.get<PaginatedResponse<User>>("/admin/users", {
      params: { page, page_size },
    });
    return res.data;
  },

  async updateItemStatus(itemId: number, status: ItemStatus): Promise<Item> {
    const res = await apiClient.patch<Item>(`/admin/items/${itemId}/status`, {
      status,
    });
    return res.data;
  },

  async listLockedVerifications(
    page = 1,
    page_size = 20
  ): Promise<PaginatedResponse<AdminLockedVerificationItem>> {
    const res = await apiClient.get<PaginatedResponse<AdminLockedVerificationItem>>(
      "/admin/verifications/locked",
      { params: { page, page_size } }
    );
    return res.data;
  },

  async reviewLockedVerification(
    matchId: number,
    payload: AdminLockedVerificationReviewRequest
  ): Promise<AdminLockedVerificationReviewResponse> {
    const res = await apiClient.post<AdminLockedVerificationReviewResponse>(
      `/admin/verifications/${matchId}/review`,
      payload
    );
    return res.data;
  },
};
