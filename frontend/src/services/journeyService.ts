import { apiClient } from "./api";
import type {
  Journey,
  JourneyAnalysisResponse,
  JourneyEvent,
  RouteDefinition,
} from "../types";

export const journeyService = {
  async createJourney(payload: {
    item_id: number;
    journey_name: string;
    start_location: string;
    destination: string;
    visited_locations: JourneyEvent[];
    approximate_times?: Record<string, string>;
    route_details?: Record<string, unknown>;
  }): Promise<Journey> {
    const res = await apiClient.post<Journey>("/journeys", payload);
    return res.data;
  },

  async getJourney(journeyId: number): Promise<Journey> {
    const res = await apiClient.get<Journey>(`/journeys/${journeyId}`);
    return res.data;
  },

  async updateJourney(
    journeyId: number,
    payload: {
      journey_name?: string;
      start_location?: string;
      destination?: string;
      visited_locations?: JourneyEvent[];
      approximate_times?: Record<string, string>;
      route_details?: Record<string, unknown>;
    }
  ): Promise<Journey> {
    const res = await apiClient.put<Journey>(`/journeys/${journeyId}`, payload);
    return res.data;
  },

  async analyzeJourney(
    journeyId: number,
    routes: RouteDefinition[] = []
  ): Promise<JourneyAnalysisResponse> {
    const res = await apiClient.post<JourneyAnalysisResponse>(
      `/journeys/${journeyId}/analyze`,
      { routes }
    );
    return res.data;
  },
};
