import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type LeafTone = "calm" | "soon" | "alarm" | "quiet";

export interface Leaf {
  tone: LeafTone;
  heading: string;
  value: ReactNode;
  unit?: string;
  footer: string;
}

const BAND: Record<LeafTone, string> = {
  calm: "bg-primary text-primary-foreground",
  soon: "bg-accent text-accent-foreground",
  alarm: "bg-destructive text-destructive-foreground",
  quiet: "bg-surface-muted text-text-secondary",
};

const VALUE: Record<LeafTone, string> = {
  calm: "text-primary",
  soon: "text-text-primary",
  alarm: "text-destructive",
  quiet: "text-text-muted",
};

function Sheet({ leaf, className, ...props }: { leaf: Leaf; className?: string; "aria-hidden"?: boolean }) {
  return (
    <div className={cn("overflow-hidden rounded-lg border border-border bg-surface text-center", className)} {...props}>
      <p className={cn("border-b-4 border-dotted border-surface px-4 pb-2 pt-2.5 text-sm font-semibold", BAND[leaf.tone])}>{leaf.heading}</p>
      <div className="flex h-44 flex-col items-center justify-center">
        <span className={cn("flex text-[7rem] font-extrabold leading-[0.95] tracking-[-0.04em] tabular-nums", VALUE[leaf.tone])}>
          {leaf.value}
        </span>
        {leaf.unit && <span className="mt-1 text-base font-semibold text-text-primary">{leaf.unit}</span>}
      </div>
      <p className="mx-4 border-t border-border py-3 text-sm text-text-secondary">{leaf.footer}</p>
    </div>
  );
}

/** A page of a tear-off calendar. The torn page falls away and shows the page below it. */
export function CalendarLeaf({ leaf, torn, className }: { leaf: Leaf; torn?: Leaf | null; className?: string }) {
  return (
    <div className={cn("relative w-full max-w-72 pb-2.5", className)}>
      <div className="absolute inset-x-3 bottom-0 h-8 rounded-lg border border-border bg-surface-muted" aria-hidden />
      <div className="absolute inset-x-1.5 bottom-[5px] h-8 rounded-lg border border-border bg-surface" aria-hidden />
      <Sheet leaf={leaf} className="relative" />
      {torn && (
        <Sheet
          leaf={torn}
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 origin-top-left animate-leaf-tear shadow-dialog motion-reduce:hidden"
        />
      )}
    </div>
  );
}
