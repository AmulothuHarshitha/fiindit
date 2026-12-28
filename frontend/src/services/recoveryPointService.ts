import { apiClient } from "./api";
import type {
  MatchHandoverContext,
  QRCodeGenerateResponse,
  RecoveryPoint,
} from "../types";

export const recoveryPointService = {
  async list(): Promise<RecoveryPoint[]> {
    const res = await apiClient.get<RecoveryPoint[]>("/recovery-points");
    return res.data;
  },

  async getById(pointId: number): Promise<RecoveryPoint> {
    const res = await apiClient.get<RecoveryPoint>(`/recovery-points/${pointId}`);
    return res.data;
  },

  async create(payload: {
    name: string;
    description?: string;
    location: string;
    landmark?: string;
    latitude: number;
    longitude: number;
    is_active?: boolean;
    is_synthetic_demo?: boolean;
  }): Promise<RecoveryPoint> {
    const res = await apiClient.post<RecoveryPoint>("/recovery-points", payload);
    return res.data;
  },

  async update(
    pointId: number,
    payload: {
      name?: string;
      description?: string;
      location?: string;
      landmark?: string;
      latitude?: number;
      longitude?: number;
      is_active?: boolean;
      is_synthetic_demo?: boolean;
    }
  ): Promise<RecoveryPoint> {
    const res = await apiClient.put<RecoveryPoint>(
      `/recovery-points/${pointId}`,
      payload
    );
    return res.data;
  },

  async listHandoverContexts(
    recoveryPointId?: number
  ): Promise<MatchHandoverContext[]> {
    const res = await apiClient.get<MatchHandoverContext[]>(
      "/recovery-points/matches/handover-contexts",
      {
        params:
          recoveryPointId !== undefined
            ? { recovery_point_id: recoveryPointId }
            : undefined,
      }
    );
    return res.data;
  },

  async getMatchHandover(matchId: number): Promise<MatchHandoverContext> {
    const res = await apiClient.get<MatchHandoverContext>(
      `/recovery-points/matches/${matchId}/handover`
    );
    return res.data;
  },

  async selectHandoverPoint(
    matchId: number,
    recoveryPointId: number,
    scheduledHandoverAt?: string
  ): Promise<MatchHandoverContext> {
    const res = await apiClient.post<MatchHandoverContext>(
      `/recovery-points/matches/${matchId}/select`,
      {
        recovery_point_id: recoveryPointId,
        ...(scheduledHandoverAt ? { scheduled_handover_at: scheduledHandoverAt } : {}),
      }
    );
    return res.data;
  },

  async proposeLocation(
    matchId: number,
    payload: {
      place_name: string;
      address: string;
      landmark?: string;
      latitude: number;
      longitude: number;
      scheduled_handover_at?: string;
    }
  ): Promise<MatchHandoverContext> {
    const res = await apiClient.post<MatchHandoverContext>(
      `/recovery-points/matches/${matchId}/propose-location`,
      payload
    );
    return res.data;
  },

  async respondLocationProposal(
    matchId: number,
    decision: "accept" | "reject",
    reason?: string
  ): Promise<MatchHandoverContext> {
    const res = await apiClient.post<MatchHandoverContext>(
      `/recovery-points/matches/${matchId}/respond-proposal`,
      {
        decision,
        ...(reason?.trim() ? { reason: reason.trim() } : {}),
      }
    );
    return res.data;
  },

  async updateSchedule(
    matchId: number,
    scheduledHandoverAt: string
  ): Promise<MatchHandoverContext> {
    const res = await apiClient.post<MatchHandoverContext>(
      `/recovery-points/matches/${matchId}/schedule`,
      { scheduled_handover_at: scheduledHandoverAt }
    );
    return res.data;
  },

  async confirmHandover(matchId: number): Promise<MatchHandoverContext> {
    const res = await apiClient.post<MatchHandoverContext>(
      `/recovery-points/matches/${matchId}/confirm-handover`
    );
    return res.data;
  },

  async generateQr(
    pointId: number,
    baseUrl?: string
  ): Promise<QRCodeGenerateResponse> {
    const res = await apiClient.post<QRCodeGenerateResponse>(
      `/recovery-points/${pointId}/generate-qr`,
      undefined,
      {
        params: baseUrl ? { base_url: baseUrl } : undefined,
      }
    );
    return res.data;
  },
};
