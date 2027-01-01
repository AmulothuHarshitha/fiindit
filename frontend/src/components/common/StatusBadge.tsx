import React from "react";

const VARIANT_CLASSES: Record<string, string> = {
  active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  matched: "bg-indigo-50 text-indigo-700 border-indigo-200",
  completed: "bg-emerald-100 text-emerald-800 border-emerald-300",
  partially_confirmed: "bg-amber-50 text-amber-800 border-amber-200",
  returned: "bg-emerald-100/80 text-emerald-800 border-emerald-200",
  closed: "bg-slate-100 text-slate-600 border-slate-200",
  suggested: "bg-violet-50 text-violet-700 border-violet-200",
  under_review: "bg-amber-50 text-amber-800 border-amber-200",
  verified: "bg-emerald-50 text-emerald-700 border-emerald-200",
  rejected: "bg-rose-50 text-rose-700 border-rose-200",
  manual_approved: "bg-indigo-50 text-indigo-800 border-indigo-200",
  manual_rejected: "bg-rose-100 text-rose-800 border-rose-300",
  handover_location_confirmed: "bg-emerald-50 text-emerald-800 border-emerald-200",
  handover_schedule_updated: "bg-violet-50 text-violet-800 border-violet-200",
  chat_message: "bg-indigo-50 text-indigo-800 border-indigo-200",
  pending: "bg-amber-50 text-amber-800 border-amber-200",
  not_configured: "bg-slate-100 text-slate-700 border-slate-300",
  not_started: "bg-slate-100 text-slate-700 border-slate-300",
  failed: "bg-rose-50 text-rose-700 border-rose-200",
  locked: "bg-rose-100 text-rose-800 border-rose-300",
  expired: "bg-slate-100 text-slate-600 border-slate-300",
  lost: "bg-violet-50 text-violet-700 border-violet-200",
  found: "bg-indigo-50 text-indigo-700 border-indigo-200",
  strong_candidate: "bg-violet-50 text-violet-800 border-violet-200",
  possible_candidate: "bg-indigo-50 text-indigo-800 border-indigo-200",
  manual_review: "bg-amber-50 text-amber-800 border-amber-200",
  weak_candidate: "bg-slate-100 text-slate-700 border-slate-200",
  high: "bg-rose-50 text-rose-700 border-rose-200",
  medium: "bg-violet-50 text-violet-800 border-violet-200",
  low: "bg-slate-100 text-slate-700 border-slate-200",
  potential_match: "bg-violet-50 text-violet-800 border-violet-200",
};

export const StatusBadge: React.FC<{ value: string; label?: string }> = ({
  value,
  label,
}) => {
  const key = value.toLowerCase();
  const cls = VARIANT_CLASSES[key] || "bg-slate-100 text-slate-700 border-slate-200";
  const display =
    label ||
    value
      .split("_")
      .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
      .join(" ");
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${cls}`}
    >
      {display}
    </span>
  );
};
