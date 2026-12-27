import React from "react";
import { AlertCircle, CheckCircle2, Info, AlertTriangle } from "lucide-react";

interface AlertBannerProps {
  variant?: "error" | "success" | "warning" | "info";
  title?: string;
  message: string;
  className?: string;
  dark?: boolean;
}

const STYLES = {
  error: "border-rose-200 bg-rose-50/90 text-rose-900",
  success: "border-emerald-200 bg-emerald-50/90 text-emerald-900",
  warning: "border-amber-200 bg-amber-50/90 text-amber-900",
  info: "border-[#DDD6FE] bg-[#F5F3FF] text-[#2E1065]",
};

const DARK_STYLES = {
  error: "border-rose-400/35 bg-rose-950/75 text-rose-100 backdrop-blur-md",
  success: "border-emerald-400/35 bg-emerald-950/75 text-emerald-100 backdrop-blur-md",
  warning: "border-amber-400/35 bg-amber-950/75 text-amber-100 backdrop-blur-md",
  info: "border-violet-400/35 bg-violet-950/75 text-violet-100 backdrop-blur-md",
};

const ICONS = {
  error: AlertCircle,
  success: CheckCircle2,
  warning: AlertTriangle,
  info: Info,
};

export const AlertBanner: React.FC<AlertBannerProps> = ({
  variant = "info",
  title,
  message,
  className = "",
  dark = false,
}) => {
  const Icon = ICONS[variant];
  const palette = dark ? DARK_STYLES[variant] : STYLES[variant];
  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      className={`flex items-start gap-3 rounded-xl border p-4 text-sm ${palette} ${className}`}
    >
      <Icon className="mt-0.5 h-5 w-5 shrink-0" />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        <p className="whitespace-pre-line">{message}</p>
      </div>
    </div>
  );
};
