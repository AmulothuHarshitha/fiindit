import { API_BASE_URL, API_V1_PREFIX, AUTH_EXPIRED_EVENT } from "./api";
import { tokenStorage } from "../utils/storage";

export type RealtimeEventType =
  | "connected"
  | "handover_updated"
  | "notifications_updated"
  | "chat_updated"
  | "reconnect_sync";

export interface RealtimeEvent {
  type: RealtimeEventType;
  event_id: string;
  match_id?: number;
  action?: string;
  notification_type?: string;
  updated_at?: string;
}

type RealtimeListener = (event: RealtimeEvent) => void;

const MAX_SEEN_IDS = 300;
const BASE_RETRY_MS = 2000;
const MAX_RETRY_MS = 30000;

function parseSseBlock(rawBlock: string): RealtimeEvent | null {
  const lines = rawBlock.split(/\r?\n/);
  let eventType: string = "";
  let eventId: string = "";
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(":")) continue;
    if (line.startsWith("event:")) {
      eventType = line.slice(6).trim();
    } else if (line.startsWith("id:")) {
      eventId = line.slice(3).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trim());
    }
  }

  if (dataLines.length === 0) return null;
  try {
    const parsed = JSON.parse(dataLines.join("\n")) as Partial<RealtimeEvent>;
    const resolvedType = (parsed.type || eventType || "") as RealtimeEventType;
    if (!resolvedType) return null;
    return {
      type: resolvedType,
      event_id: String(parsed.event_id || eventId || `${resolvedType}:${Date.now()}`),
      match_id: parsed.match_id,
      action: parsed.action,
      notification_type: parsed.notification_type,
      updated_at: parsed.updated_at,
    };
  } catch {
    return null;
  }
}

class RealtimeService {
  private listeners = new Set<RealtimeListener>();
  private seenIds: string[] = [];
  private seenSet = new Set<string>();
  private abortController: AbortController | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryAttempt = 0;
  private connected = false;
  private running = false;
  private visibilityAttached = false;

  subscribe(listener: RealtimeListener): () => void {
    this.listeners.add(listener);
    this.attachVisibilityListener();
    this.ensureConnection();

    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.stop();
      }
    };
  }

  isStreamConnected(): boolean {
    return this.connected;
  }

  private recordEventId(eventId: string): boolean {
    if (!eventId) return true;
    if (this.seenSet.has(eventId)) return false;
    this.seenSet.add(eventId);
    this.seenIds.push(eventId);
    if (this.seenIds.length > MAX_SEEN_IDS) {
      const oldest = this.seenIds.shift();
      if (oldest) this.seenSet.delete(oldest);
    }
    return true;
  }

  private emit(event: RealtimeEvent): void {
    if (event.type !== "reconnect_sync" && !this.recordEventId(event.event_id)) {
      return;
    }
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(event);
      } catch {
        // Isolate subscriber errors
      }
    }
  }

  private handleVisibilityChange = (): void => {
    if (typeof document === "undefined") return;
    if (document.visibilityState === "hidden") {
      this.disconnectStreamOnly();
      return;
    }
    if (this.listeners.size > 0 && tokenStorage.getToken()) {
      this.retryAttempt = 0;
      this.ensureConnection();
      this.emit({
        type: "reconnect_sync",
        event_id: `vis:${Date.now()}`,
        updated_at: new Date().toISOString(),
      });
    }
  };

  private attachVisibilityListener(): void {
    if (this.visibilityAttached || typeof document === "undefined") return;
    document.addEventListener("visibilitychange", this.handleVisibilityChange);
    this.visibilityAttached = true;
  }

  private detachVisibilityListener(): void {
    if (!this.visibilityAttached || typeof document === "undefined") return;
    document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    this.visibilityAttached = false;
  }

  private clearRetryTimer(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private disconnectStreamOnly(): void {
    this.clearRetryTimer();
    this.connected = false;
    this.running = false;
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }

  stop(): void {
    this.disconnectStreamOnly();
    this.detachVisibilityListener();
  }

  resetForTests(): void {
    this.stop();
    this.listeners.clear();
    this.seenIds = [];
    this.seenSet.clear();
    this.retryAttempt = 0;
  }

  private scheduleReconnect(): void {
    if (
      this.listeners.size === 0 ||
      (typeof document !== "undefined" && document.visibilityState === "hidden") ||
      !tokenStorage.getToken()
    ) {
      return;
    }
    this.clearRetryTimer();
    const delayMs = Math.min(
      MAX_RETRY_MS,
      BASE_RETRY_MS * Math.pow(2, this.retryAttempt)
    );
    this.retryAttempt = Math.min(this.retryAttempt + 1, 5);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.ensureConnection();
    }, delayMs);
  }

  ensureConnection(): void {
    if (this.running || this.listeners.size === 0) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    const token = tokenStorage.getToken();
    if (!token || typeof fetch !== "function") return;

    void this.connectLoop(token);
  }

  private async connectLoop(token: string): Promise<void> {
    this.running = true;
    const controller = new AbortController();
    this.abortController = controller;

    try {
      const response = await fetch(
        `${API_BASE_URL}${API_V1_PREFIX}/realtime/events`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "text/event-stream",
          },
          signal: controller.signal,
        }
      );

      if (response.status === 401) {
        tokenStorage.clear();
        window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
        this.running = false;
        this.connected = false;
        return;
      }

      if (!response.ok || !response.body || typeof response.body.getReader !== "function") {
        this.connected = false;
        this.running = false;
        if (!controller.signal.aborted) {
          this.scheduleReconnect();
        }
        return;
      }

      this.connected = true;
      this.retryAttempt = 0;

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";

      while (!controller.signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;

        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split(/\r?\n\r?\n/);
        buffer = blocks.pop() || "";

        for (const block of blocks) {
          const parsed = parseSseBlock(block);
          if (parsed) {
            this.emit(parsed);
          }
        }
      }
    } catch {
      // Handled safely via exponential backoff reconnect when active
    } finally {
      this.connected = false;
      this.running = false;
      if (this.abortController === controller) {
        this.abortController = null;
      }
      if (!controller.signal.aborted) {
        this.scheduleReconnect();
      }
    }
  }
}

export const realtimeService = new RealtimeService();
