import { apiClient } from "./api";
import type { NotificationItem, NotificationListResponse } from "../types";

export const notificationService = {
  async list(limit = 50, offset = 0): Promise<NotificationListResponse> {
    const res = await apiClient.get<NotificationListResponse>("/notifications", {
      params: { limit, offset },
    });
    return res.data;
  },

  async unreadCount(): Promise<{ unread_count: number }> {
    const res = await apiClient.get<{ unread_count: number }>(
      "/notifications/unread-count"
    );
    return res.data;
  },

  async markRead(notificationId: number): Promise<NotificationItem> {
    const res = await apiClient.patch<NotificationItem>(
      `/notifications/${notificationId}/read`
    );
    return res.data;
  },

  async markAllRead(): Promise<{ marked_read: number }> {
    const res = await apiClient.patch<{ marked_read: number }>(
      "/notifications/read-all"
    );
    return res.data;
  },
};
