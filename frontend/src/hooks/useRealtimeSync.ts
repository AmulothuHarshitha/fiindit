import { useEffect, useRef } from "react";
import { realtimeService, type RealtimeEvent } from "../services/realtimeService";
import { tokenStorage } from "../utils/storage";

interface UseRealtimeSyncOptions {
  enabled?: boolean;
  matchId?: number;
  fallbackIntervalMs?: number;
  onHandoverUpdate?: (event?: RealtimeEvent) => void | Promise<void>;
  onNotificationsUpdate?: (event?: RealtimeEvent) => void | Promise<void>;
  onChatUpdate?: (event?: RealtimeEvent) => void | Promise<void>;
}

/**
 * Subscribe to user-scoped SSE push events and fall back to visibility-aware polling
 * only when the stream is not actively connected and the browser tab is visible.
 */
export function useRealtimeSync({
  enabled = true,
  matchId,
  fallbackIntervalMs = 15000,
  onHandoverUpdate,
  onNotificationsUpdate,
  onChatUpdate,
}: UseRealtimeSyncOptions): void {
  const handoverCbRef = useRef(onHandoverUpdate);
  const notifCbRef = useRef(onNotificationsUpdate);
  const chatCbRef = useRef(onChatUpdate);

  useEffect(() => {
    handoverCbRef.current = onHandoverUpdate;
  }, [onHandoverUpdate]);

  useEffect(() => {
    notifCbRef.current = onNotificationsUpdate;
  }, [onNotificationsUpdate]);

  useEffect(() => {
    chatCbRef.current = onChatUpdate;
  }, [onChatUpdate]);

  useEffect(() => {
    if (!enabled) return;

    let handoverInFlight = false;
    let notifInFlight = false;
    let chatInFlight = false;
    let handoverPending = false;
    let notifPending = false;
    let chatPending = false;

    const triggerHandover = (ev?: RealtimeEvent) => {
      const cb = handoverCbRef.current;
      if (!cb) return;
      if (handoverInFlight) {
        handoverPending = true;
        return;
      }
      handoverInFlight = true;
      void Promise.resolve(cb(ev)).finally(() => {
        handoverInFlight = false;
        if (handoverPending) {
          handoverPending = false;
          triggerHandover(ev);
        }
      });
    };

    const triggerNotif = (ev?: RealtimeEvent) => {
      const cb = notifCbRef.current;
      if (!cb) return;
      if (notifInFlight) {
        notifPending = true;
        return;
      }
      notifInFlight = true;
      void Promise.resolve(cb(ev)).finally(() => {
        notifInFlight = false;
        if (notifPending) {
          notifPending = false;
          triggerNotif(ev);
        }
      });
    };

    const triggerChat = (ev?: RealtimeEvent) => {
      const cb = chatCbRef.current;
      if (!cb) return;
      if (chatInFlight) {
        chatPending = true;
        return;
      }
      chatInFlight = true;
      void Promise.resolve(cb(ev)).finally(() => {
        chatInFlight = false;
        if (chatPending) {
          chatPending = false;
          triggerChat(ev);
        }
      });
    };

    const unsubscribe = realtimeService.subscribe((ev) => {
      if (ev.type === "handover_updated") {
        if (matchId === undefined || ev.match_id === undefined || ev.match_id === matchId) {
          triggerHandover(ev);
        }
        return;
      }
      if (ev.type === "notifications_updated") {
        triggerNotif(ev);
        return;
      }
      if (ev.type === "chat_updated") {
        if (matchId === undefined || ev.match_id === undefined || ev.match_id === matchId) {
          triggerChat(ev);
        }
        return;
      }
      if (ev.type === "reconnect_sync") {
        triggerHandover(ev);
        triggerNotif(ev);
        triggerChat(ev);
      }
    });

    const intervalId = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      if (!tokenStorage.getToken()) {
        return;
      }
      // Avoid redundant polling while the live SSE stream is connected
      if (realtimeService.isStreamConnected()) {
        return;
      }
      triggerHandover();
      triggerNotif();
      triggerChat();
    }, fallbackIntervalMs);

    return () => {
      clearInterval(intervalId);
      unsubscribe();
    };
  }, [enabled, matchId, fallbackIntervalMs]);
}
