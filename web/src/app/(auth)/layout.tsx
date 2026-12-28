"use client";

import { DEFAULT_APP_NAME, LOGO_SVG } from "@/lib/brand";
import { SourceNotice } from "@/components/source-notice";
import { LanguageSwitcher } from "@/components/language-switcher";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ShieldEllipsis } from "lucide-react";
import { api } from "@/lib/api";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const t = useTranslations("common");
  const { data: branding } = useQuery({
    queryKey: ["branding"],
    queryFn: () => api.getBranding(),
    staleTime: Infinity,
  });
  const appName = branding?.app_name || DEFAULT_APP_NAME;

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 py-12 bg-background overflow-y-auto">
      {/* Logo */}
      <div className="mb-8 flex flex-col items-center gap-2">
        {branding?.app_name ? (
          <div className="flex items-center gap-2.5">
            <ShieldEllipsis className="h-6 w-6 text-primary" aria-hidden />
            <span className="text-xl font-semibold text-text-primary">{appName}</span>
          </div>
        ) : (
          <>
            <img src={LOGO_SVG} alt="" className="h-20 w-20 rounded-xl" />
            <span className="text-3xl font-semibold text-text-primary">{appName}</span>
          </>
        )}
        <p className="text-base text-text-muted">{t("tagline")}</p>
      </div>

      {/* Card */}
      <div className="w-full max-w-md bg-surface rounded-xl shadow-dialog border border-border p-8">
        {children}
      </div>

      {/* Disclaimer */}
      <p className="mt-6 max-w-md text-center text-xs text-text-muted leading-relaxed">
        {t("disclaimer", { appName })}
      </p>

      <LanguageSwitcher className="mt-4" />

      {/* Attribution */}
      <SourceNotice className="mt-3" />
    </div>
  );
}
