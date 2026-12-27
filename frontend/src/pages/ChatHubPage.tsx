import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Lock, MessageSquare, Sparkles } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useRealtimeSync } from "../hooks/useRealtimeSync";
import { chatService } from "../services/chatService";
import { recoveryPointService } from "../services/recoveryPointService";
import type { MatchHandoverContext } from "../types";
import { AlertBanner } from "../components/common/AlertBanner";
import { EmptyState } from "../components/common/EmptyState";
import { LoadingSkeleton } from "../components/common/LoadingSkeleton";
import { StatusBadge } from "../components/common/StatusBadge";
import { parseApiError } from "../utils/error";

export const ChatHubPage: React.FC = () => {
  const { user } = useAuth();
  const [contexts, setContexts] = useState<MatchHandoverContext[]>([]);
  const [unreadByMatch, setUnreadByMatch] = useState<Record<number, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadChats = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const [ctxs, unreadRes] = await Promise.all([
        recoveryPointService.listHandoverContexts(),
        chatService.getUnreadCount().catch(() => ({ unread_count: 0, by_match: {} })),
      ]);
      setContexts(ctxs);
      setUnreadByMatch(unreadRes.by_match || {});
    } catch (err) {
      if (!silent) setError(parseApiError(err).message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadChats(false);
  }, [loadChats]);

  useRealtimeSync({
    enabled: Boolean(user),
    onChatUpdate: () => loadChats(true),
    onHandoverUpdate: () => loadChats(true),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#141236]">Private Owner–Finder Chats</h1>
          <p className="text-sm text-slate-600">
            Communicate securely with matched participants. Conversations are isolated by match ID
            and never expose phone numbers or private verification answers.
          </p>
        </div>
        <Link to="/inbox" className="btn-secondary text-xs">
          <Sparkles className="h-4 w-4 text-[#6D28D9]" />
          Open Lost Item Inbox
        </Link>
      </div>

      {error && <AlertBanner variant="error" message={error} />}

      {loading ? (
        <LoadingSkeleton lines={4} />
      ) : contexts.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No active match conversations yet"
          description="Once an AI match is detected for your lost or found item, private Owner–Finder chat unlocks here."
          action={
            <Link to="/search" className="btn-primary">
              Run AI Discovery
            </Link>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {contexts.map((ctx) => {
            const unread = unreadByMatch[ctx.match_id] || 0;
            const counterparty =
              ctx.user_role === "owner"
                ? ctx.finder_participant?.display_name || "Finder"
                : ctx.owner_participant?.display_name || "Item Owner";
            const counterpartyRole = ctx.user_role === "owner" ? "Finder" : "Item Owner";
            return (
              <div
                key={ctx.match_id}
                className="card flex flex-col justify-between gap-4 transition hover:border-[#6D28D9]/40"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EDE9FE] px-2.5 py-0.5 text-xs font-semibold text-[#5B21B6]">
                      <Lock className="h-3 w-3" />
                      Match #{ctx.match_id}
                    </span>
                    <div className="flex items-center gap-2">
                      <StatusBadge value={ctx.match_status} />
                      {unread > 0 && (
                        <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-bold text-white">
                          {unread} unread
                        </span>
                      )}
                    </div>
                  </div>
                  <h2 className="text-base font-bold text-[#141236]">
                    {ctx.lost_item_name} &harr; {ctx.found_item_name}
                  </h2>
                  <p className="text-xs text-slate-600">
                    Chatting with <strong>{counterparty}</strong> ({counterpartyRole})
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#ECE8FA] pt-3">
                  <Link
                    to={`/matches/${ctx.match_id}`}
                    className="text-xs font-semibold text-[#5B4DF6] hover:underline"
                  >
                    Match Details
                  </Link>
                  <Link
                    to={`/matches/${ctx.match_id}/chat`}
                    className="btn-primary px-3.5 py-2 text-xs"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Open Private Chat
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
