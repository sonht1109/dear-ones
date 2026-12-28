"use client";

import { useState } from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { Info } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

export function TooltipProvider({ children }: { children: React.ReactNode }) {
  return (
    <TooltipPrimitive.Provider delayDuration={80}>
      {children}
    </TooltipPrimitive.Provider>
  );
}

export function Tooltip({
  content,
  children,
  open,
  onOpenChange,
}: {
  content: string;
  children: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <TooltipPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side="top"
          sideOffset={6}
          collisionPadding={8}
          className={cn(
            "z-50 max-w-60 rounded-md bg-text-primary px-3 py-2 text-xs text-background shadow-md",
            "animate-fade-in"
          )}
        >
          {content}
          <TooltipPrimitive.Arrow className="fill-text-primary" />
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

/** An info button that explains the label next to it. */
export function InfoTip({ label, content }: { label: string; content: string }) {
  const t = useTranslations("common");
  const [open, setOpen] = useState(false);
  return (
    <TooltipProvider>
      <Tooltip content={content} open={open} onOpenChange={setOpen}>
        <button
          type="button"
          aria-label={t("about", { label })}
          // A touch screen has no hover. Radix closes the tooltip on a click, unless the default is prevented.
          onClick={(e) => {
            e.preventDefault();
            setOpen(true);
          }}
          className="-my-1.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md align-middle text-text-muted transition-colors hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Info className="h-4 w-4" aria-hidden />
        </button>
      </Tooltip>
    </TooltipProvider>
  );
}
