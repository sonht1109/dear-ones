import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, OctagonAlert } from "lucide-react";
import { cn } from "@/lib/utils";

const TONES = {
  info: { Icon: Info, box: "border-border bg-surface-muted", icon: "text-text-muted" },
  success: { Icon: CheckCircle2, box: "border-success-200 bg-success-50", icon: "text-success-700" },
  warning: { Icon: AlertTriangle, box: "border-warning-500 bg-warning-50", icon: "text-warning-700" },
  danger: { Icon: OctagonAlert, box: "border-destructive bg-destructive-50", icon: "text-destructive-700" },
};

export function Notice({ tone = "info", title, className, role, children }: {
  tone?: keyof typeof TONES;
  title?: string;
  className?: string;
  role?: "status" | "alert";
  children?: ReactNode;
}) {
  const { Icon, box, icon } = TONES[tone];
  return (
    <div role={role} className={cn("flex items-start gap-3 rounded-lg border px-4 py-3 text-sm", box, className)}>
      <Icon className={cn("mt-0.5 h-5 w-5 flex-shrink-0", icon)} aria-hidden />
      <div className="min-w-0 space-y-1 text-text-primary">
        {title && <p className="font-semibold">{title}</p>}
        {children}
      </div>
    </div>
  );
}
