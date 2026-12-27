import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Lock, ShieldAlert, ShieldCheck } from "lucide-react";
import { adminService } from "../services/adminService";
import type {
  AdminDashboard,
  AdminLockedVerificationItem,
  AdminReviewDecision,
  Item,
  ItemStatus,
  User,
} from "../types";
import { AlertBanner } from "../components/common/AlertBanner";
import { LoadingSkeleton } from "../components/common/LoadingSkeleton";
import { StatusBadge } from "../components/common/StatusBadge";
import { parseApiError } from "../utils/error";
import { formatDateTime, formatScorePercent } from "../utils/format";

export const AdminDashboardPage: React.FC = () => {
  const [dashboard, setDashboard] = useState<AdminDashboard | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [lockedVerifications, setLockedVerifications] = useState<
    AdminLockedVerificationItem[]
  >([]);
  const [reviewDecisionByMatch, setReviewDecisionByMatch] = useState<
    Record<number, AdminReviewDecision>
  >({});
  const [reviewReasonByMatch, setReviewReasonByMatch] = useState<Record<number, string>>(
    {}
  );
  const [submittingReviewMatchId, setSubmittingReviewMatchId] = useState<number | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dash, itemsRes, usersRes, lockedRes] = await Promise.all([
        adminService.getDashboard(),
        adminService.listItems(1, 20),
        adminService.listUsers(1, 20),
        adminService.listLockedVerifications(1, 20),
      ]);
      setDashboard(dash);
      setItems(itemsRes.items);
      setUsers(usersRes.items);
      setLockedVerifications(lockedRes.items);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleStatusChange = async (itemId: number, status: ItemStatus) => {
    setError(null);
    setNotice(null);
    try {
      const updated = await adminService.updateItemStatus(itemId, status);
      setItems((prev) => prev.map((it) => (it.id === itemId ? updated : it)));
      setNotice(`Item #${itemId} status updated to '${status}'.`);
    } catch (err) {
      setError(parseApiError(err).message);
    }
  };

  const handleLockedReviewSubmit = async (
    e: React.FormEvent,
    item: AdminLockedVerificationItem
  ) => {
    e.preventDefault();
    if (submittingReviewMatchId === item.match_id) return;
    const decision =
      reviewDecisionByMatch[item.match_id] || "manual_approved";
    const reason = (reviewReasonByMatch[item.match_id] || "").trim();
    if (reason.length < 10) {
      setError("Please enter a review reason of at least 10 characters.");
      return;
    }

    setError(null);
    setNotice(null);
    setSubmittingReviewMatchId(item.match_id);
    try {
      const res = await adminService.reviewLockedVerification(item.match_id, {
        decision,
        reason,
      });
      setLockedVerifications((prev) =>
        prev.map((row) =>
          row.verification_id === item.verification_id
            ? {
                ...row,
                match_status: res.new_match_status,
                is_cryptographically_verified: false,
                admin_review: {
                  id: res.review_id,
                  verification_id: res.verification_id,
                  match_id: res.match_id,
                  decision: res.decision,
                  reason: res.reason,
                  new_match_status: res.new_match_status,
                  reviewed_at: res.reviewed_at,
                  is_cryptographically_verified: false,
                  disclaimer:
                    "Manual administrator review approves or rejects supervised recovery coordination only; it does not mark the match as cryptographically verified.",
                },
              }
            : row
        )
      );
      setReviewReasonByMatch((prev) => ({ ...prev, [item.match_id]: "" }));
      setNotice(res.message);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setSubmittingReviewMatchId(null);
    }
  };

  const chartData = dashboard
    ? [
        { name: "Users", count: dashboard.total_users },
        { name: "Lost", count: dashboard.lost_reports },
        { name: "Found", count: dashboard.found_reports },
        { name: "Matches", count: dashboard.potential_matches },
        { name: "Verified", count: dashboard.verified_recoveries },
        { name: "Active", count: dashboard.active_reports },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2.5">
        <ShieldCheck className="h-6 w-6 text-[#6D28D9]" />
        <div>
          <h1 className="text-2xl font-bold text-[#141236]">Admin Console</h1>
          <p className="text-sm text-slate-600">
            Platform metrics, user directory, and item moderation backed by admin-only APIs.
          </p>
        </div>
      </div>

      {error && <AlertBanner variant="error" message={error} />}
      {notice && <AlertBanner variant="success" message={notice} />}

      {loading ? (
        <LoadingSkeleton lines={5} />
      ) : (
        <>
          {dashboard && (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                {[
                  { label: "Total Users", val: dashboard.total_users },
                  { label: "Lost Reports", val: dashboard.lost_reports },
                  { label: "Found Reports", val: dashboard.found_reports },
                  { label: "Potential Matches", val: dashboard.potential_matches },
                  { label: "Cryptographic Verified", val: dashboard.verified_recoveries },
                  { label: "Locked Sessions", val: dashboard.locked_verifications ?? 0 },
                  { label: "Active Reports", val: dashboard.active_reports },
                ].map((m) => (
                  <div key={m.label} className="card py-4">
                    <p className="text-xs text-slate-500">{m.label}</p>
                    <p className="mt-1 text-2xl font-bold text-[#141236]">{m.val}</p>
                  </div>
                ))}
              </div>

              <div className="card">
                <h2 className="mb-3 text-sm font-bold text-[#141236]">Platform Overview</h2>
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#6D28D9" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {/* Locked Verification Sessions Manual Review */}
          <section className="card space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Lock className="h-5 w-5 text-rose-600" />
                <div>
                  <h2 className="text-base font-bold text-[#141236]">
                    Locked Verification Sessions — Manual Admin Review ({lockedVerifications.length})
                  </h2>
                  <p className="text-xs text-slate-600">
                    Review locked matches safely without resetting verification history or viewing
                    private challenge answers or PBKDF2 hashes. Manual decisions never mark a
                    match cryptographically verified.
                  </p>
                </div>
              </div>
            </div>

            {lockedVerifications.length === 0 ? (
              <p className="text-xs text-slate-500">No locked verification sessions require review.</p>
            ) : (
              <div className="space-y-4">
                {lockedVerifications.map((lv) => {
                  const selectedDecision =
                    reviewDecisionByMatch[lv.match_id] || "manual_approved";
                  const reasonVal = reviewReasonByMatch[lv.match_id] || "";
                  return (
                    <div
                      key={lv.verification_id}
                      className="rounded-xl border border-slate-200 bg-[#FAF9FE] p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[#141236]">
                              Match #{lv.match_id}
                            </span>
                            <StatusBadge value={lv.verification_status} />
                            <StatusBadge value={lv.match_status} />
                            <span className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                              Not Cryptographically Verified
                            </span>
                          </div>
                          <p className="text-xs text-slate-600">
                            Session <span className="font-mono">{lv.session_id}</span> &bull;{" "}
                            Attempts {lv.attempts}/{lv.max_attempts} &bull; Match score{" "}
                            <span className="font-semibold">
                              {formatScorePercent(lv.overall_score)}
                            </span>{" "}
                            &bull; Locked {formatDateTime(lv.created_at)}
                          </p>
                        </div>
                        <Link
                          to={`/matches/${lv.match_id}`}
                          className="text-xs font-semibold text-[#6D28D9] hover:underline"
                        >
                          Inspect Match Details
                        </Link>
                      </div>

                      <div className="grid gap-3 text-xs sm:grid-cols-2">
                        <div className="rounded-lg border border-slate-200 bg-white p-3">
                          <p className="font-semibold text-[#141236]">
                            Lost Item #{lv.lost_item_id}: {lv.lost_item_name}
                          </p>
                          <p className="mt-0.5 text-slate-600">
                            Owner: {lv.owner_name} (ID #{lv.owner_id})
                          </p>
                          <p className="text-slate-600">
                            Category: {lv.lost_item_category || "—"} &bull; Colour:{" "}
                            {lv.lost_item_color || "—"} &bull; Location:{" "}
                            {lv.lost_item_location || "—"}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-200 bg-white p-3">
                          <p className="font-semibold text-[#141236]">
                            Found Item #{lv.found_item_id}: {lv.found_item_name}
                          </p>
                          <p className="mt-0.5 text-slate-600">
                            Finder: {lv.finder_name} (ID #{lv.finder_id})
                          </p>
                          <p className="text-slate-600">
                            Category: {lv.found_item_category || "—"} &bull; Colour:{" "}
                            {lv.found_item_color || "—"} &bull; Location:{" "}
                            {lv.found_item_location || "—"}
                          </p>
                        </div>
                      </div>

                      {lv.admin_review ? (
                        <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-3 text-xs text-indigo-950 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <ShieldAlert className="h-4 w-4 text-indigo-700" />
                            <span className="font-bold">Recorded Manual Review Decision:</span>
                            <StatusBadge value={lv.admin_review.decision} />
                            <span className="text-indigo-800">
                              ({formatDateTime(lv.admin_review.reviewed_at)})
                            </span>
                          </div>
                          <p>
                            <span className="font-semibold">Reason:</span>{" "}
                            {lv.admin_review.reason}
                          </p>
                          <p className="text-[11px] text-indigo-800">
                            {lv.admin_review.disclaimer}
                          </p>
                        </div>
                      ) : (
                        <form
                          onSubmit={(e) => handleLockedReviewSubmit(e, lv)}
                          className="space-y-3 rounded-lg border border-slate-200 bg-white p-3"
                        >
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                              <label
                                htmlFor={`review-decision-${lv.match_id}`}
                                className="mb-1 block text-xs font-semibold text-[#141236]"
                              >
                                Manual Review Decision
                              </label>
                              <select
                                id={`review-decision-${lv.match_id}`}
                                value={selectedDecision}
                                onChange={(e) =>
                                  setReviewDecisionByMatch((prev) => ({
                                    ...prev,
                                    [lv.match_id]: e.target.value as AdminReviewDecision,
                                  }))
                                }
                                className="input-field text-xs"
                              >
                                <option value="manual_approved">
                                  Manual Approve (Supervised Recovery — Not Cryptographically Verified)
                                </option>
                                <option value="manual_rejected">
                                  Manual Reject (Close Match Review)
                                </option>
                              </select>
                            </div>
                            <div className="flex items-end">
                              <p className="text-[11px] text-slate-500">
                                Recording a decision preserves{" "}
                                <span className="font-mono">{lv.session_id}</span> as locked and
                                logs an audit event without exposing private answers.
                              </p>
                            </div>
                          </div>

                          <div>
                            <label
                              htmlFor={`review-reason-${lv.match_id}`}
                              className="mb-1 block text-xs font-semibold text-[#141236]"
                            >
                              Administrator Review Reason *
                            </label>
                            <textarea
                              id={`review-reason-${lv.match_id}`}
                              rows={2}
                              required
                              minLength={10}
                              className="input-field text-xs"
                              placeholder="Document why supervised manual approval or rejection is being recorded..."
                              value={reasonVal}
                              onChange={(e) =>
                                setReviewReasonByMatch((prev) => ({
                                  ...prev,
                                  [lv.match_id]: e.target.value,
                                }))
                              }
                            />
                          </div>

                          <button
                            type="submit"
                            disabled={submittingReviewMatchId === lv.match_id}
                            className="btn-primary text-xs"
                          >
                            <ShieldCheck className="h-4 w-4" />
                            {submittingReviewMatchId === lv.match_id
                              ? "Recording..."
                              : "Record Review Decision"}
                          </button>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Items Moderation */}
          <section className="card overflow-x-auto">
            <h2 className="mb-4 text-base font-bold text-[#141236]">
              Item Reports Moderation ({items.length})
            </h2>
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">ID</th>
                  <th className="py-2 pr-3">Item</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Location</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Update Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((it) => (
                  <tr key={it.id}>
                    <td className="py-2.5 pr-3 font-medium">#{it.id}</td>
                    <td className="py-2.5 pr-3 font-semibold text-[#141236]">{it.item_name}</td>
                    <td className="py-2.5 pr-3">
                      <StatusBadge value={it.report_type} />
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600">{it.location || "—"}</td>
                    <td className="py-2.5 pr-3">
                      <StatusBadge value={it.status} />
                    </td>
                    <td className="py-2.5">
                      <select
                        aria-label={`Status for item ${it.id}`}
                        value={it.status}
                        onChange={(e) =>
                          handleStatusChange(it.id, e.target.value as ItemStatus)
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        <option value="active">active</option>
                        <option value="matched">matched</option>
                        <option value="returned">returned</option>
                        <option value="closed">closed</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* Users Directory */}
          <section className="card overflow-x-auto">
            <h2 className="mb-4 text-base font-bold text-[#141236]">
              Registered Users ({users.length})
            </h2>
            <table className="w-full min-w-[540px] text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">ID</th>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Email</th>
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2">Active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 pr-3">#{u.id}</td>
                    <td className="py-2.5 pr-3 font-semibold">{u.full_name}</td>
                    <td className="py-2.5 pr-3 text-slate-600">{u.email}</td>
                    <td className="py-2.5 pr-3">
                      <StatusBadge value={u.role} />
                    </td>
                    <td className="py-2.5">{u.is_active ? "Yes" : "No"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
};
