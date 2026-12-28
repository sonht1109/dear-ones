import type { ReactNode } from "react";
import { InfoTip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export const listClass = "divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface";

export function PageHeader({ title, subtitle, children }: {
  title: string;
  subtitle?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        <h1 className="text-balance text-2xl font-bold tracking-tight text-text-primary [overflow-wrap:anywhere] md:text-3xl">
          {title}
        </h1>
        {subtitle && <p className="mt-1 max-w-prose text-base text-text-secondary">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function SectionHeading({ title, count, id, children }: {
  title: string;
  count?: number;
  id?: string;
  children?: ReactNode;
}) {
  return (
    <div className="mb-3 flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <h2 id={id} className="text-lg font-bold text-text-primary">
        {title}
        {!!count && <span className="ml-2 font-medium tabular-nums text-text-muted">{count}</span>}
      </h2>
      {children}
    </div>
  );
}

export function DetailList({ className, children }: { className?: string; children: ReactNode }) {
  return <dl className={cn("space-y-3 sm:space-y-2.5", className)}>{children}</dl>;
}

export function Detail({ label, info, children }: { label: string; info?: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-6 text-sm sm:grid-cols-[15rem_1fr]">
      <dt className="text-text-muted">
        {label}
        {info && <InfoTip label={label} content={info} />}
      </dt>
      <dd className="min-w-0 font-medium text-text-primary [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

export function EmptyState({ title, children, action }: {
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-dashed border-border px-5 py-8 sm:px-8">
      {title && <p className="text-base font-semibold text-text-primary">{title}</p>}
      {children && <p className="mt-1 max-w-prose text-base text-text-secondary">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
