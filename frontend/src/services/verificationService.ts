import { apiClient } from "./api";
import type {
  PrivateFeatureInput,
  VerificationContextResponse,
  VerificationRecoveryRequest,
  VerificationResponse,
} from "../types";

export const verificationService = {
  async getContext(matchId: number): Promise<VerificationContextResponse> {
    const res = await apiClient.get<VerificationContextResponse>(
      `/verification/${matchId}/context`
    );
    return res.data;
  },

  async setupChallengeAndStart(
    matchId: number,
    payload: {
      question: string;
      answer: string;
      confirm_answer: string;
    }
  ): Promise<VerificationResponse> {
    const res = await apiClient.post<VerificationResponse>(
      `/verification/${matchId}/setup`,
      payload
    );
    return res.data;
  },

  async startVerification(
    matchId: number,
    payload?: {
      private_features?: PrivateFeatureInput[];
      max_attempts?: number;
      ttl_minutes?: number;
    }
  ): Promise<VerificationResponse> {
    const res = await apiClient.post<VerificationResponse>(
      `/verification/${matchId}/start`,
      payload ?? {}
    );
    return res.data;
  },

  async submitAnswers(
    matchId: number,
    submittedAnswers: Record<string, string>
  ): Promise<VerificationResponse> {
    const res = await apiClient.post<VerificationResponse>(
      `/verification/${matchId}/answer`,
      { submitted_answers: submittedAnswers }
    );
    return res.data;
  },

  async getStatus(matchId: number): Promise<VerificationResponse> {
    const res = await apiClient.get<VerificationResponse>(
      `/verification/${matchId}/status`
    );
    return res.data;
  },

  async recoverLockedSession(
    matchId: number,
    payload?: VerificationRecoveryRequest
  ): Promise<VerificationResponse> {
    const res = await apiClient.post<VerificationResponse>(
      `/verification/${matchId}/recover`,
      payload ?? {}
    );
    return res.data;
  },
};
