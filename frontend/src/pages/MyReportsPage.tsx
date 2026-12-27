import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Compass, FolderKanban, Inbox, Pencil, Trash2, CheckCircle } from "lucide-react";
import { itemService } from "../services/itemService";
import type { Item, ItemReportType, ItemStatus } from "../types";
import { AlertBanner } from "../components/common/AlertBanner";
import { AuthImage } from "../components/common/AuthImage";
import { ConfirmDialog } from "../components/common/ConfirmDialog";
import { EmptyState } from "../components/common/EmptyState";
import { LoadingSkeleton } from "../components/common/LoadingSkeleton";
import { StatusBadge } from "../components/common/StatusBadge";
import { parseApiError } from "../utils/error";
import { formatDateTime } from "../utils/format";

export const MyReportsPage: React.FC = () => {
  const [items, setItems] = useState<Item[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [reportType, setReportType] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const [confirmTarget, setConfirmTarget] = useState<{
    item: Item;
    action: "close" | "delete";
  } | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const fetchItems = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await itemService.listMyItems({
        report_type: (reportType || undefined) as ItemReportType | undefined,
        status: (statusFilter || undefined) as ItemStatus | undefined,
        page,
        page_size: 9,
      });
      setItems(res.items);
      setTotalPages(res.meta.total_pages);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [page, reportType, statusFilter]);

  useEffect(() => {
    void fetchItems();
  }, [fetchItems]);

  const handleConfirmedAction = async () => {
    if (!confirmTarget) return;
    setActionLoading(true);
    setError(null);
    try {
      if (confirmTarget.action === "close") {
        await itemService.closeItem(confirmTarget.item.id);
        setActionMsg(`Report #${confirmTarget.item.id} marked as closed.`);
      } else {
        const res = await itemService.deleteItem(confirmTarget.item.id);
        setActionMsg(res.message);
      }
      setConfirmTarget(null);
      await fetchItems();
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#141236]">My Item Reports</h1>
          <p className="text-sm text-slate-600">
            View your submitted lost and found reports, launch AI matching, or close recovered items.
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/report-lost" className="btn-primary">
            + Report Lost
          </Link>
          <Link to="/report-found" className="btn-secondary">
            + Report Found
          </Link>
        </div>
      </div>

      {error && <AlertBanner variant="error" message={error} />}
      {actionMsg && <AlertBanner variant="success" message={actionMsg} />}

      {/* Filters */}
      <div className="card flex flex-wrap items-center gap-4 py-4">
        <div>
          <label className="mr-2 text-xs font-semibold text-slate-600">Type</label>
          <select
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            value={reportType}
            onChange={(e) => {
              setPage(1);
              setReportType(e.target.value);
            }}
          >
            <option value="">All types</option>
            <option value="lost">Lost</option>
            <option value="found">Found</option>
          </select>
        </div>
        <div>
          <label className="mr-2 text-xs font-semibold text-slate-600">Status</label>
          <select
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="matched">Matched</option>
            <option value="returned">Returned</option>
            <option value="closed">Closed</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <LoadingSkeleton key={idx} lines={4} />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="No reports match your filters"
          description="Try clearing filters or submit a new lost or found item report."
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <article key={item.id} className="card flex flex-col justify-between gap-4 p-5">
              <div className="space-y-3">
                <AuthImage
                  key={`report-${item.id}-${item.image_url || ""}`}
                  itemId={item.id}
                  hasImage={item.has_image}
                  imageUrl={item.image_url}
                  alt={item.item_name}
                  className="h-44 w-full rounded-lg object-cover"
                />

                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Link to={`/items/${item.id}`} className="text-base font-bold text-[#141236] hover:text-[#6D28D9]">
                      {item.item_name}
                    </Link>
                    <p className="text-xs text-slate-500">
                      #{item.id} &bull; {item.category || "Uncategorized"} &bull;{" "}
                      {item.color || "Colour unspecified"}
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <StatusBadge value={item.report_type} />
                    <StatusBadge value={item.status} />
                  </div>
                </div>

                <p className="line-clamp-2 text-sm text-slate-600">{item.description}</p>
                <div className="space-y-1 text-xs text-slate-500">
                  <p>
                    Location: {item.location || "Location not provided"}
                    {item.location_category ? ` (${item.location_category})` : ""} &bull;{" "}
                    {formatDateTime(item.event_time || item.reported_at)}
                  </p>
                  {item.location_description && (
                    <p className="line-clamp-1 italic text-slate-500">
                      {item.location_description}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                <Link
                  to={`/items/${item.id}`}
                  className="btn-secondary px-3 py-1.5 text-xs"
                >
                  Details
                </Link>
                {item.status !== "closed" && item.status !== "returned" && (
                  <Link
                    to={`/items/${item.id}?edit=1`}
                    className="btn-secondary px-3 py-1.5 text-xs"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </Link>
                )}
                {item.report_type === "lost" && (
                  <>
                    <Link
                      to={`/inbox/${item.id}`}
                      className="btn-secondary px-3 py-1.5 text-xs"
                    >
                      <Inbox className="h-3.5 w-3.5" />
                      Match Inbox
                    </Link>
                    <Link
                      to={`/search?itemId=${item.id}`}
                      className="btn-primary flex-1 px-3 py-1.5 text-xs"
                    >
                      <Compass className="h-3.5 w-3.5" />
                      AI Match
                    </Link>
                  </>
                )}
                {item.status !== "closed" && (
                  <button
                    type="button"
                    onClick={() => setConfirmTarget({ item, action: "close" })}
                    className="btn-secondary px-3 py-1.5 text-xs"
                  >
                    <CheckCircle className="h-3.5 w-3.5" />
                    Close
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`Delete report ${item.item_name}`}
                  onClick={() => setConfirmTarget({ item, action: "delete" })}
                  className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="btn-secondary px-3 py-1.5 text-xs"
          >
            Previous
          </button>
          <span className="text-xs font-medium text-slate-600">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="btn-secondary px-3 py-1.5 text-xs"
          >
            Next
          </button>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.action === "delete" ? "Delete Item Report?" : "Close Item Report?"
        }
        message={
          confirmTarget?.action === "delete"
            ? `Are you sure you want to delete '${confirmTarget.item.item_name}'? Reports linked to matches will be closed safely.`
            : `Mark '${confirmTarget?.item.item_name}' as closed?`
        }
        confirmLabel={confirmTarget?.action === "delete" ? "Delete" : "Close Report"}
        danger={confirmTarget?.action === "delete"}
        loading={actionLoading}
        onConfirm={handleConfirmedAction}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
};
