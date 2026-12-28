import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Inbox,
  MapPin,
  MessageSquare,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { matchService } from "../services/matchService";
import { useRealtimeSync } from "../hooks/useRealtimeSync";
import type {
  InboxFilterOption,
  InboxSortOption,
  LostItemInboxOverview,
  LostItemMatchInboxDetailResponse,
} from "../types";
import { AlertBanner } from "../components/common/AlertBanner";
import { AuthImage } from "../components/common/AuthImage";
import { EmptyState } from "../components/common/EmptyState";
import { LoadingSkeleton } from "../components/common/LoadingSkeleton";
import { StatusBadge } from "../components/common/StatusBadge";
import { parseApiError } from "../utils/error";
import { areFrontendCategoriesCompatible } from "../utils/category";
import { formatDateTime, formatScorePercent } from "../utils/format";

const FILTER_OPTIONS: { value: InboxFilterOption; label: string }[] = [
  { value: "all", label: "All Potential Matches" },
  { value: "high", label: "High Matches" },
  { value: "medium", label: "Medium Matches" },
  { value: "low", label: "Low Matches" },
  { value: "contacted", label: "Contacted" },
  { value: "uncontacted", label: "Uncontacted" },
  { value: "verified", label: "Ownership Verification Completed" },
  { value: "returned", label: "Returned" },
];

const SORT_OPTIONS: { value: InboxSortOption; label: string }[] = [
  { value: "score_desc", label: "Highest similarity score" },
  { value: "recent_found", label: "Most recent Found Item" },
  { value: "oldest_found", label: "Oldest Found Item" },
];

export const LostItemInboxPage: React.FC = () => {
  const { lostItemId } = useParams();
  const navigate = useNavigate();
  const requestedLostId = lostItemId ? Number(lostItemId) : 0;

  const [overviews, setOverviews] = useState<LostItemInboxOverview[]>([]);
  const [selectedLostId, setSelectedLostId] = useState<number>(requestedLostId || 0);
  const [detail, setDetail] = useState<LostItemMatchInboxDetailResponse | null>(null);

  const [filterBy, setFilterBy] = useState<InboxFilterOption>("all");
  const [sortBy, setSortBy] = useState<InboxSortOption>("score_desc");
  const [page, setPage] = useState<number>(1);
  const pageSize = 10;

  const [loadingOverview, setLoadingOverview] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoadingOverview(true);
        setError(null);
      }
      try {
        const res = await matchService.getLostItemsInbox();
        setOverviews(res.items);
        if (res.items.length > 0) {
          const validRequested =
            requestedLostId > 0 &&
            res.items.some((i) => i.lost_item_id === requestedLostId);
          if (validRequested) {
            setSelectedLostId(requestedLostId);
          } else {
            setSelectedLostId((prev) =>
              prev && res.items.some((i) => i.lost_item_id === prev)
                ? prev
                : res.items[0].lost_item_id
            );
          }
        }
      } catch (err) {
        if (!silent) setError(parseApiError(err).message);
      } finally {
        if (!silent) setLoadingOverview(false);
      }
    },
    [requestedLostId]
  );

  const loadDetail = useCallback(
    async (targetLostId: number, silent = false) => {
      if (!targetLostId) {
        setDetail(null);
        return;
      }
      if (!silent) {
        setLoadingDetail(true);
        setError(null);
      }
      try {
        const res = await matchService.getLostItemMatchInbox(targetLostId, {
          filter_by: filterBy,
          sort_by: sortBy,
          page,
          page_size: pageSize,
        });
        const compatibleCandidates = res.candidates.filter((c) =>
          areFrontendCategoriesCompatible(
            res.lost_item.category,
            c.found_item_category,
            res.lost_item.item_name,
            c.found_item_name,
            undefined,
            c.found_item_description
          )
        );
        setDetail({
          ...res,
          candidates: compatibleCandidates,
        });
      } catch (err) {
        if (!silent) {
          setError(parseApiError(err).message);
          setDetail(null);
        }
      } finally {
        if (!silent) setLoadingDetail(false);
      }
    },
    [filterBy, sortBy, page]
  );

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  useEffect(() => {
    const activeId = requestedLostId || selectedLostId;
    if (activeId > 0) {
      void loadDetail(activeId, false);
    }
  }, [requestedLostId, selectedLostId, loadDetail]);

  const silentRefresh = useCallback(async () => {
    await loadOverview(true);
    const activeId = requestedLostId || selectedLostId;
    if (activeId > 0) {
      await loadDetail(activeId, true);
    }
  }, [loadOverview, loadDetail, requestedLostId, selectedLostId]);

  useRealtimeSync({
    onChatUpdate: silentRefresh,
    onHandoverUpdate: silentRefresh,
    onNotificationsUpdate: silentRefresh,
  });

  const handleSelectLostItem = (id: number) => {
    setSelectedLostId(id);
    setFilterBy("all");
    setSortBy("score_desc");
    setPage(1);
    navigate(`/inbox/${id}`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#141236]">
            Lost Item Match Inbox — Multiple Finder Management
          </h1>
          <p className="text-sm text-slate-600">
            Review potential Found Item matches grouped under each of your Lost Items and manage
            private conversations independently.
          </p>
        </div>
        <Link to="/report-lost" className="btn-primary text-xs">
          Report Lost Item
        </Link>
      </div>

      {error && <AlertBanner variant="error" message={error} />}

      {/* Section 1: My Lost Items & Potential Finders */}
      <section className="card space-y-4">
        <div className="flex items-center gap-2">
          <Inbox className="h-5 w-5 text-[#6D28D9]" />
          <h2 className="text-base font-bold text-[#141236]">
            My Lost Items &amp; Potential Finders
          </h2>
        </div>

        {loadingOverview ? (
          <LoadingSkeleton lines={3} />
        ) : overviews.length === 0 && !detail ? (
          <EmptyState
            icon={Inbox}
            title="No lost items reported yet"
            description="Submit a lost-item report first so FindIt AI can group potential matches here."
            action={
              <Link to="/report-lost" className="btn-primary">
                Report Lost Item
              </Link>
            }
          />
        ) : overviews.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {overviews.map((item) => {
              const isSelected = (requestedLostId || selectedLostId) === item.lost_item_id;
              return (
                <button
                  key={item.lost_item_id}
                  type="button"
                  onClick={() => handleSelectLostItem(item.lost_item_id)}
                  className={`flex gap-3 rounded-xl border p-3.5 text-left transition ${
                    isSelected
                      ? "border-[#6D28D9] bg-violet-50/70 shadow-sm"
                      : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <AuthImage
                    itemId={item.lost_item_id}
                    hasImage={item.has_image}
                    imageUrl={item.image_url}
                    alt={item.item_name}
                    className="h-20 w-20 shrink-0 rounded-lg object-cover border border-slate-200"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="truncate text-sm font-bold text-[#141236]">
                        {item.item_name}
                      </p>
                      <span className="shrink-0 text-[11px] font-semibold text-slate-500">
                        #{item.lost_item_id}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-[#6D28D9]">
                      {item.total_matches} Potential{" "}
                      {item.total_matches === 1 ? "Finder" : "Finders"}
                    </p>
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
                      <span>
                        Highest Score:{" "}
                        <strong>
                          {item.highest_score !== null && item.highest_score !== undefined
                            ? formatScorePercent(item.highest_score)
                            : "—"}
                        </strong>
                      </span>
                      <span>
                        Contacted: <strong>{item.contacted_finders}</strong>
                      </span>
                      <span>
                        Pending: <strong>{item.pending_conversations}</strong>
                      </span>
                    </div>
                    {item.unread_messages > 0 && (
                      <span className="inline-block rounded-full bg-[#6D28D9] px-2 py-0.5 text-[10px] font-bold text-white">
                        {item.unread_messages} unread chat{" "}
                        {item.unread_messages === 1 ? "message" : "messages"}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        ) : null}
      </section>

      {/* Section 2: Potential Finders List for Selected Lost Item */}
      {(detail || loadingDetail) && (
        <section className="card space-y-5">
          {detail && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#6D28D9]">
                    Lost Item #{detail.lost_item.lost_item_id}
                  </p>
                  <h2 className="text-lg font-bold text-[#141236]">
                    Potential Finders for &ldquo;{detail.lost_item.item_name}&rdquo;
                  </h2>
                  <p className="text-xs text-slate-600">
                    {detail.lost_item.total_matches} total candidate(s) &bull;{" "}
                    {detail.lost_item.contacted_finders} contacted &bull;{" "}
                    {detail.lost_item.pending_conversations} pending
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div>
                    <label
                      htmlFor="inbox-filter-select"
                      className="mb-1 block text-[11px] font-semibold text-slate-600"
                    >
                      Filter Candidates
                    </label>
                    <select
                      id="inbox-filter-select"
                      aria-label="Filter candidate matches"
                      className="input-field py-1.5 text-xs"
                      value={filterBy}
                      onChange={(e) => {
                        setFilterBy(e.target.value as InboxFilterOption);
                        setPage(1);
                      }}
                    >
                      {FILTER_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="inbox-sort-select"
                      className="mb-1 block text-[11px] font-semibold text-slate-600"
                    >
                      Sort By
                    </label>
                    <select
                      id="inbox-sort-select"
                      aria-label="Sort candidate matches"
                      className="input-field py-1.5 text-xs"
                      value={sortBy}
                      onChange={(e) => {
                        setSortBy(e.target.value as InboxSortOption);
                        setPage(1);
                      }}
                    >
                      {SORT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <AlertBanner
                variant="info"
                message={detail.score_disclaimer}
              />
            </>
          )}

          {loadingDetail ? (
            <LoadingSkeleton lines={4} />
          ) : !detail || detail.candidates.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title={
                filterBy === "all"
                  ? "No compatible Found Item matches yet"
                  : "No matching Found Items for this filter"
              }
              description={
                filterBy === "all"
                  ? "No category-compatible found-item reports match this lost item yet. Incompatible categories are excluded automatically."
                  : "Try switching to All Potential Matches or running AI Discovery for this lost item."
              }
              action={
                filterBy !== "all" ? (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterBy("all");
                      setPage(1);
                    }}
                    className="btn-secondary text-xs"
                  >
                    Show All Potential Matches
                  </button>
                ) : (
                  <Link
                    to={`/search?itemId=${requestedLostId || selectedLostId}`}
                    className="btn-primary text-xs"
                  >
                    Run AI Match Search
                  </Link>
                )
              }
            />
          ) : (
            <div className="space-y-4">
              {detail.candidates.map((cand) => (
                <article
                  key={cand.match_id}
                  className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-[#FAF9FE] p-4 sm:flex-row sm:items-start"
                >
                  <AuthImage
                    itemId={cand.found_item_id}
                    hasImage={cand.has_found_image}
                    imageUrl={cand.found_item_image_url}
                    alt={cand.found_item_name}
                    className="h-32 w-full shrink-0 rounded-lg object-cover border border-slate-200 sm:w-32"
                  />

                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-bold text-[#141236]">
                            {cand.found_item_name}
                          </h3>
                          <span className="text-xs font-semibold text-slate-500">
                            Found Item #{cand.found_item_id}
                          </span>
                          <StatusBadge value={cand.priority_level} label={cand.priority_label} />
                          <StatusBadge value={cand.match_status} />
                          {cand.is_returned && <StatusBadge value="returned" />}
                        </div>
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
                          <UserCheck className="h-3.5 w-3.5 text-[#0F766E]" />
                          Finder: <strong>{cand.finder_display_name}</strong>
                          <span className="text-slate-400">&bull;</span>
                          <span
                            className={`font-semibold ${
                              cand.owner_contacted ? "text-emerald-700" : "text-amber-700"
                            }`}
                          >
                            {cand.owner_contacted
                              ? `Contacted (${cand.message_count} ${
                                  cand.message_count === 1 ? "msg" : "msgs"
                                })`
                              : "Uncontacted"}
                          </span>
                        </p>
                      </div>

                      <div className="text-right">
                        <p className="text-xl font-extrabold text-[#141236]">
                          {formatScorePercent(cand.overall_score)}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          AI Similarity Score (Not proof of ownership)
                        </p>
                      </div>
                    </div>

                    <p className="text-xs text-slate-700">{cand.found_item_description}</p>
                    <p className="text-xs text-slate-600">
                      <strong>Why it matched:</strong> {cand.explanation}
                    </p>

                    <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500">
                      {cand.found_location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-[#10B981]" />
                          {cand.found_location}
                          {cand.found_location_category
                            ? ` (${cand.found_location_category})`
                            : ""}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" />
                        Reported: {formatDateTime(cand.found_reported_at)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Link
                        to={`/matches/${cand.match_id}/chat`}
                        className="btn-primary px-3 py-1.5 text-xs"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span>Open Private Chat</span>
                        {cand.unread_count > 0 && (
                          <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-bold text-[#141236]">
                            {cand.unread_count} unread
                          </span>
                        )}
                      </Link>
                      <Link
                        to={`/matches/${cand.match_id}`}
                        className="btn-secondary px-3 py-1.5 text-xs"
                      >
                        Inspect Evidence
                      </Link>
                      <Link
                        to={`/verification/${cand.match_id}`}
                        className="btn-secondary px-3 py-1.5 text-xs"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Verify Ownership
                      </Link>
                    </div>
                  </div>
                </article>
              ))}

              {/* Pagination */}
              {detail.meta.total_pages > 1 && (
                <div className="flex items-center justify-between border-t border-slate-200 pt-3 text-xs text-slate-600">
                  <span>
                    Page {detail.meta.page} of {detail.meta.total_pages} (
                    {detail.meta.total_items} candidates)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="btn-secondary px-2.5 py-1 text-xs disabled:opacity-50"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={page >= detail.meta.total_pages}
                      onClick={() =>
                        setPage((p) => Math.min(detail.meta.total_pages, p + 1))
                      }
                      className="btn-secondary px-2.5 py-1 text-xs disabled:opacity-50"
                    >
                      Next
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
