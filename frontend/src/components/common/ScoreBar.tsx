import React from "react";
import { formatScorePercent } from "../../utils/format";

interface ScoreBarProps {
  label: string;
  score: number | null | undefined;
}

export const ScoreBar: React.FC<ScoreBarProps> = ({ label, score }) => {
  const available = score !== null && score !== undefined && !Number.isNaN(score);
  const pct = available ? Math.max(0, Math.min(100, Math.round(score * 100))) : 0;

  let barColor = "bg-slate-300";
  if (available) {
    if (pct >= 75) barColor = "bg-gradient-to-r from-[#7C3AED] to-[#4F46E5]";
    else if (pct >= 50) barColor = "bg-[#6366F1]";
    else barColor = "bg-amber-500";
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs font-medium">
        <span className="text-slate-700">{label}</span>
        <span className={available ? "font-semibold text-[#141236]" : "italic text-slate-400"}>
          {formatScorePercent(score)}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-[#ECE8FA]">
        {available && (
          <div
            className={`h-full rounded-full transition-all duration-300 ${barColor}`}
            style={{ width: `${pct}%` }}
          />
        )}
      </div>
    </div>
  );
};
