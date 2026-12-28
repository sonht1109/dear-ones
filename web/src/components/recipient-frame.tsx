import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ShieldEllipsis } from "lucide-react";
import { LanguageSwitcher } from "@/components/language-switcher";
import { SourceNotice } from "@/components/source-notice";
import { api } from "@/lib/api";
import { DEFAULT_APP_NAME, LOGO_SVG } from "@/lib/brand";
import { cn } from "@/lib/utils";

export function useAppName() {
  const { data: branding } = useQuery({
    queryKey: ["branding"],
    queryFn: () => api.getBranding(),
    staleTime: Infinity,
  });
  return { appName: branding?.app_name || DEFAULT_APP_NAME, isCustom: !!branding?.app_name };
}

/** The emails have the same band at the top, so that a recipient knows the page. */
export function RecipientHeader({ label, className, children }: {
  label?: string;
  className?: string;
  children?: ReactNode;
}) {
  const { appName, isCustom } = useAppName();
  return (
    <header
      className={cn(
        "border-b-4 border-dotted border-background bg-shell text-white print:border-none print:bg-transparent print:text-black",
        className
      )}
    >
      <div className="mx-auto flex min-h-16 w-full max-w-2xl items-center gap-3 px-4 py-3">
        {isCustom ? (
          <ShieldEllipsis className="h-6 w-6 flex-shrink-0 text-accent" aria-hidden />
        ) : (
          <img src={LOGO_SVG} alt="" className="h-9 w-9 flex-shrink-0" />
        )}
        <span className="min-w-0 truncate text-lg font-bold">{appName}</span>
        <div className="ml-auto flex flex-shrink-0 items-center gap-2 text-sm text-white/80 print:text-black">
          {label && <span>{label}</span>}
          {children}
        </div>
      </div>
    </header>
  );
}

export function RecipientFrame({ label, footer, children }: {
  label?: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <RecipientHeader label={label} />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-10 sm:py-14">{children}</main>
      <footer className="space-y-3 px-4 pb-8 text-center text-xs text-text-muted">
        <LanguageSwitcher className="print:hidden" />
        {footer && <p>{footer}</p>}
        <SourceNotice />
      </footer>
    </div>
  );
}
