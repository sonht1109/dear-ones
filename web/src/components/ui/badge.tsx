import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const TONES = {
  neutral: "bg-surface-muted text-text-secondary",
  primary: "bg-primary-100 text-primary-700",
  success: "bg-success-50 text-success-700",
  warning: "bg-warning-100 text-warning-700",
  danger: "bg-destructive-50 text-destructive-700",
};

export function Badge({ tone = "neutral", className, children }: {
  tone?: keyof typeof TONES;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={cn("inline-flex flex-shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", TONES[tone], className)}>
      {children}
    </span>
  );
}
