import { apiClient } from "./api";
import type {
  ChatLocationSource,
  ChatMessage,
  ChatMessageType,
  MatchConversation,
  UnreadChatSummary,
} from "../types";

export const chatService = {
  async getUnreadCount(): Promise<UnreadChatSummary> {
    const res = await apiClient.get<UnreadChatSummary>("/chat/unread-count");
    return res.data;
  },

  async getConversation(matchId: number): Promise<MatchConversation> {
    const res = await apiClient.get<MatchConversation>(`/chat/matches/${matchId}`);
    return res.data;
  },

  async sendMessage(
    matchId: number,
    payload: {
      message_type?: ChatMessageType;
      content: string;
      latitude?: number;
      longitude?: number;
      location_label?: string;
      location_source?: ChatLocationSource;
      explicit_location_consent?: boolean;
      recovery_point_id?: number;
    }
  ): Promise<ChatMessage> {
    const res = await apiClient.post<ChatMessage>(
      `/chat/matches/${matchId}/messages`,
      payload
    );
    return res.data;
  },

  async markRead(matchId: number): Promise<{ match_id: number; marked_read: number }> {
    const res = await apiClient.patch<{ match_id: number; marked_read: number }>(
      `/chat/matches/${matchId}/read`
    );
    return res.data;
  },
};
