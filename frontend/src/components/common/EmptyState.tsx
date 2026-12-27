import React from "react";
import type { LucideIcon } from "lucide-react";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon: Icon,
  title,
  description,
  action,
}) => (
  <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D8D2F2] bg-[#FAF9FE] px-6 py-12 text-center">
    <div className="rounded-2xl bg-[#EDE9FE] p-3.5 text-[#6D28D9]">
      <Icon className="h-6 w-6" />
    </div>
    <h3 className="mt-4 text-base font-semibold text-[#141236]">{title}</h3>
    <p className="mt-1 max-w-md text-sm text-slate-600">{description}</p>
    {action && <div className="mt-5">{action}</div>}
  </div>
);
