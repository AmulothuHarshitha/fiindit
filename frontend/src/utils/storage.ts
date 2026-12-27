const TOKEN_KEY = "findit_access_token";
const USER_KEY = "findit_user";
const JOURNEY_MAP_KEY = "findit_item_journeys";

/**
 * Stores Bearer JWT in sessionStorage (cleared when the browser tab closes).
 * Note: Bearer tokens in Web Storage remain accessible to same-origin JS;
 * production deployments should prefer HttpOnly cookies when supported.
 */
export const tokenStorage = {
  getToken(): string | null {
    return sessionStorage.getItem(TOKEN_KEY);
  },
  setToken(token: string): void {
    sessionStorage.setItem(TOKEN_KEY, token);
  },
  getUserJson(): string | null {
    return sessionStorage.getItem(USER_KEY);
  },
  setUserJson(json: string): void {
    sessionStorage.setItem(USER_KEY, json);
  },
  clear(): void {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
  },
};

/**
 * Tracks created journey IDs per lost item (since Phase 2 exposes GET /journeys/{id}
 * without a GET /journeys list endpoint). Contains only IDs, never private answers.
 */
export function getSavedJourneyIdsForItem(itemId: number): number[] {
  try {
    const raw = localStorage.getItem(JOURNEY_MAP_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, number[]>;
    return Array.isArray(parsed[String(itemId)]) ? parsed[String(itemId)] : [];
  } catch {
    return [];
  }
}

export function saveJourneyIdForItem(itemId: number, journeyId: number): void {
  try {
    const raw = localStorage.getItem(JOURNEY_MAP_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, number[]>) : {};
    const existing = Array.isArray(parsed[String(itemId)]) ? parsed[String(itemId)] : [];
    if (!existing.includes(journeyId)) {
      parsed[String(itemId)] = [...existing, journeyId];
      localStorage.setItem(JOURNEY_MAP_KEY, JSON.stringify(parsed));
    }
  } catch {
    // ignore storage quota errors
  }
}
