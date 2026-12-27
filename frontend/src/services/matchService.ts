import { apiClient } from "./api";
import type {
  ExpandSearchRequest,
  ExpandSearchResponse,
  InboxFilterOption,
  InboxSortOption,
  LostItemInboxSummaryResponse,
  LostItemMatchInboxDetailResponse,
  MatchItemSummary,
  MatchSearchResponse,
  MyMatchesResponse,
} from "../types";

export const matchService = {
  async searchMatches(lostItemId: number): Promise<MatchSearchResponse> {
    const res = await apiClient.post<MatchSearchResponse>(
      `/matching/search/${lostItemId}`
    );
    return res.data;
  },

  async expandSearch(
    lostItemId: number,
    payload: ExpandSearchRequest
  ): Promise<ExpandSearchResponse> {
    const res = await apiClient.post<ExpandSearchResponse>(
      `/matching/expand-search/${lostItemId}`,
      payload
    );
    return res.data;
  },

  async getMatchDetail(matchId: number): Promise<MatchItemSummary> {
    const res = await apiClient.get<MatchItemSummary>(
      `/matching/matches/${matchId}`
    );
    return res.data;
  },

  async getMyMatches(lostItemId?: number): Promise<MyMatchesResponse> {
    const res = await apiClient.get<MyMatchesResponse>("/matching/my-matches", {
      params: lostItemId ? { lost_item_id: lostItemId } : undefined,
    });
    return res.data;
  },

  async getLostItemsInbox(): Promise<LostItemInboxSummaryResponse> {
    const res = await apiClient.get<LostItemInboxSummaryResponse>("/matching/inbox");
    return res.data;
  },

  async getLostItemMatchInbox(
    lostItemId: number,
    params?: {
      filter_by?: InboxFilterOption;
      sort_by?: InboxSortOption;
      page?: number;
      page_size?: number;
    }
  ): Promise<LostItemMatchInboxDetailResponse> {
    const res = await apiClient.get<LostItemMatchInboxDetailResponse>(
      `/matching/inbox/${lostItemId}`,
      { params }
    );
    return res.data;
  },
};
