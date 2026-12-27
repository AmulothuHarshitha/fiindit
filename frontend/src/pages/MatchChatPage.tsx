import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  CheckCheck,
  ExternalLink,
  Lock,
  MapPin,
  MessageSquare,
  Send,
  ShieldCheck,
} from "lucide-react";
import { chatService } from "../services/chatService";
import { useRealtimeSync } from "../hooks/useRealtimeSync";
import type { ChatLocationSource, MatchConversation } from "../types";
import { AlertBanner } from "../components/common/AlertBanner";
import { EmptyState } from "../components/common/EmptyState";
import { LoadingSkeleton } from "../components/common/LoadingSkeleton";
import { LocationMap } from "../components/common/LocationMap";
import { ChatLocationSharePanel } from "../components/chat/ChatLocationSharePanel";
import { parseApiError } from "../utils/error";
import { formatDateTime } from "../utils/format";

const QUICK_MESSAGES: string[] = [
  "I have arrived.",
  "Where are you?",
  "I am waiting at the entrance.",
  "Please wait for 5 minutes.",
  "I am near the security desk.",
  "I cannot find the meeting point.",
  "I have arrived at the handover point.",
  "I am standing near the security office.",
  "Please share your nearby landmark.",
];

export const MatchChatPage: React.FC = () => {
  const { matchId } = useParams();
  const numericMatchId = Number(matchId);

  const [conversation, setConversation] = useState<MatchConversation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [messageText, setMessageText] = useState("");
  const [sending, setSending] = useState(false);
  const [showLocationPanel, setShowLocationPanel] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadConversation = useCallback(
    async (silent = false) => {
      if (!numericMatchId) {
        setLoading(false);
        return;
      }
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const data = await chatService.getConversation(numericMatchId);
        setConversation(data);
        if (data.unread_count > 0) {
          await Promise.resolve(chatService.markRead(numericMatchId)).catch(() => null);
        }
      } catch (err) {
        if (!silent) setError(parseApiError(err).message);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [numericMatchId]
  );

  useEffect(() => {
    void loadConversation(false);
  }, [loadConversation]);

  const silentRefresh = useCallback(async () => {
    await loadConversation(true);
  }, [loadConversation]);

  useRealtimeSync({
    enabled: Boolean(numericMatchId),
    matchId: numericMatchId,
    onChatUpdate: silentRefresh,
  });

  useEffect(() => {
    if (bottomRef.current && typeof bottomRef.current.scrollIntoView === "function") {
      bottomRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [conversation?.messages.length]);

  const handleSendText = async (textOverride?: string) => {
    const raw = (textOverride ?? messageText).trim();
    if (!raw || !numericMatchId || sending) return;
    if (raw.length > 1000) {
      setError("Messages must be 1000 characters or fewer.");
      return;
    }
    setSending(true);
    setError(null);
    try {
      await chatService.sendMessage(numericMatchId, {
        message_type: "text",
        content: raw,
      });
      if (textOverride === undefined) {
        setMessageText("");
      }
      await loadConversation(true);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setSending(false);
    }
  };

  const handleShareLocation = async (payload: {
    latitude: number;
    longitude: number;
    location_label: string;
    location_source: ChatLocationSource;
    explicit_location_consent: boolean;
    content: string;
  }) => {
    if (!numericMatchId || sending) return;
    setSending(true);
    setError(null);
    try {
      await chatService.sendMessage(numericMatchId, {
        message_type: "location",
        ...payload,
      });
      setShowLocationPanel(false);
      await loadConversation(true);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setSending(false);
    }
  };

  const handleShareRecoveryPoint = async (pointId: number) => {
    if (!numericMatchId || sending) return;
    setSending(true);
    setError(null);
    try {
      await chatService.sendMessage(numericMatchId, {
        message_type: "recovery_point",
        recovery_point_id: pointId,
        content: "",
      });
      setShowLocationPanel(false);
      await loadConversation(true);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setSending(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <LoadingSkeleton lines={5} />
      </div>
    );
  }

  if (!conversation) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Link
          to={numericMatchId ? `/matches/${numericMatchId}` : "/dashboard"}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#6D28D9]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Match Details
        </Link>
        {error ? (
          <AlertBanner variant="error" message={error} />
        ) : (
          <EmptyState
            icon={MessageSquare}
            title="Private chat unavailable"
            description="Only the authorized Owner and Finder of this match can view or send messages."
          />
        )}
      </div>
    );
  }

  const counterpartyName =
    conversation.user_role === "owner" ? conversation.finder_name : conversation.owner_name;
  const counterpartyRole = conversation.user_role === "owner" ? "Finder" : "Item Owner";

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={`/matches/${conversation.match_id}`}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#6D28D9]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Match #{conversation.match_id}
        </Link>
        <Link
          to={`/recovery-points?matchId=${conversation.match_id}`}
          className="btn-secondary text-xs"
        >
          <MapPin className="h-3.5 w-3.5" />
          Handover Recovery Point
        </Link>
      </div>

      {/* Chat Header */}
      <div className="card space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold text-[#141236]">
                Private Handover Chat — Match #{conversation.match_id}
              </h1>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 border border-emerald-200">
                <Lock className="h-3 w-3" />
                Owner &amp; Finder Only
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Coordinating <strong>{conversation.lost_item_name}</strong> /{" "}
              <strong>{conversation.found_item_name}</strong> with{" "}
              <strong>{counterpartyName}</strong> ({counterpartyRole})
            </p>
          </div>
          {conversation.recovery_point && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/50 px-3 py-1.5 text-xs">
              <p className="font-semibold text-amber-900">
                {conversation.recovery_point.mutually_agreed
                  ? "Confirmed Handover Desk"
                  : "Selected Recovery Desk"}
                : {conversation.recovery_point.name}
              </p>
              <p className="text-[11px] text-slate-600">
                {conversation.recovery_point.location}
              </p>
            </div>
          )}
        </div>

        <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" />
          Phone numbers, email addresses, and private verification answers are never shared here.
          Location sharing always requires explicit action.
        </p>
      </div>

      {error && <AlertBanner variant="error" message={error} />}

      {/* Messages Timeline */}
      <div className="card space-y-4">
        {conversation.messages.length === 0 ? (
          <EmptyState
            icon={MessageSquare}
            title="Start coordinating handover"
            description="Send a message, use a quick prompt below, or explicitly share a meeting point on the map."
          />
        ) : (
          <div className="max-h-[460px] space-y-3 overflow-y-auto pr-1">
            {conversation.messages.map((msg) => {
              const hasSharedCoords =
                typeof msg.shared_latitude === "number" &&
                typeof msg.shared_longitude === "number";

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.is_own_message ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-3 text-sm shadow-sm ${
                      msg.is_own_message
                        ? "bg-[#171645] text-white"
                        : "border border-slate-200 bg-[#FAF9FE] text-[#141236]"
                    }`}
                  >
                    <div
                      className={`mb-1 flex flex-wrap items-center gap-2 text-[11px] ${
                        msg.is_own_message ? "text-slate-300" : "text-slate-500"
                      }`}
                    >
                      <span className="font-semibold">
                        {msg.sender_name} (
                        {msg.sender_role === "owner" ? "Item Owner" : "Finder"})
                      </span>
                    </div>

                    <p className="whitespace-pre-wrap break-words">{msg.content}</p>

                    {hasSharedCoords && (
                      <div
                        className={`mt-2.5 rounded-xl border p-2.5 text-xs space-y-2 ${
                          msg.is_own_message
                            ? "border-white/20 bg-white/10 text-white"
                            : "border-slate-200 bg-white text-[#141236]"
                        }`}
                      >
                        {msg.shared_location_label && (
                          <p className="flex items-center gap-1 font-semibold">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#10B981]" />
                            {msg.shared_location_label}
                          </p>
                        )}
                        <p className="text-[11px] opacity-85">
                          Coordinates: {msg.shared_latitude!.toFixed(4)},{" "}
                          {msg.shared_longitude!.toFixed(4)}
                        </p>
                        <div className="overflow-hidden rounded-lg bg-white text-[#141236]">
                          <LocationMap
                            heightClass="h-36"
                            points={[
                              {
                                label: msg.shared_location_label || "Shared Handover Pin",
                                locationName: msg.shared_location_label,
                                latitude: msg.shared_latitude!,
                                longitude: msg.shared_longitude!,
                                role:
                                  msg.message_type === "recovery_point"
                                    ? "recovery"
                                    : msg.sender_role === "owner"
                                    ? "lost"
                                    : "found",
                                isApproximate: false,
                              },
                            ]}
                          />
                        </div>
                        {msg.google_maps_url && (
                          <a
                            href={msg.google_maps_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`inline-flex items-center gap-1 font-semibold hover:underline ${
                              msg.is_own_message ? "text-violet-200" : "text-[#6D28D9]"
                            }`}
                          >
                            <ExternalLink className="h-3 w-3" />
                            Open Shared Location in Google Maps
                          </a>
                        )}
                      </div>
                    )}

                    <div
                      className={`mt-1.5 flex items-center justify-end gap-1.5 text-[10px] ${
                        msg.is_own_message ? "text-slate-300" : "text-slate-500"
                      }`}
                    >
                      <span>{formatDateTime(msg.created_at)}</span>
                      {msg.is_own_message && (
                        <span className="inline-flex items-center gap-0.5 font-semibold">
                          {msg.is_read ? (
                            <>
                              <CheckCheck className="h-3 w-3 text-[#10B981]" />
                              Read
                            </>
                          ) : (
                            <>
                              <Check className="h-3 w-3" />
                              Sent
                            </>
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            <div ref={bottomRef} />
          </div>
        )}

        {/* Quick Message Chips */}
        <div className="border-t border-slate-100 pt-3 space-y-2">
          <p className="text-xs font-semibold text-slate-600">Quick Messages</p>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_MESSAGES.map((qm) => (
              <button
                key={qm}
                type="button"
                disabled={sending}
                onClick={() => void handleSendText(qm)}
                className="rounded-full border border-slate-200 bg-[#FAF9FE] px-3 py-1 text-xs font-medium text-[#141236] transition hover:border-[#6D28D9] hover:bg-violet-50 disabled:opacity-50"
              >
                {qm}
              </button>
            ))}
          </div>
        </div>

        {/* Optional Explicit Location Share Panel */}
        {showLocationPanel && (
          <ChatLocationSharePanel
            recoveryPoint={conversation.recovery_point}
            sending={sending}
            onShareLocation={handleShareLocation}
            onShareRecoveryPoint={handleShareRecoveryPoint}
            onClose={() => setShowLocationPanel(false)}
          />
        )}

        {/* Text Message Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSendText();
          }}
          className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3"
        >
          <button
            type="button"
            onClick={() => setShowLocationPanel((v) => !v)}
            className="btn-secondary shrink-0 text-xs"
          >
            <MapPin className="h-3.5 w-3.5 text-[#6D28D9]" />
            {showLocationPanel ? "Hide Location Share" : "Share Location"}
          </button>

          <input
            type="text"
            aria-label="Chat message input"
            placeholder="Type a private handover message (max 1000 characters)..."
            maxLength={1000}
            className="input-field min-w-[200px] flex-1 text-sm"
            value={messageText}
            onChange={(e) => setMessageText(e.target.value)}
          />

          <button
            type="submit"
            disabled={sending || !messageText.trim()}
            className="btn-primary shrink-0 text-xs"
          >
            <Send className="h-3.5 w-3.5" />
            {sending ? "Sending..." : "Send"}
          </button>
        </form>
      </div>
    </div>
  );
};
