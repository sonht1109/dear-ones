"use client";

import { SourceNotice } from "@/components/source-notice";
import { LanguageSwitcher } from "@/components/language-switcher";
import { useTranslations } from "next-intl";
import { DEFAULT_APP_NAME, LOGO_SVG } from "@/lib/brand";
import { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api, APIError } from "@/lib/api";
import { AlertCircle, CheckCircle2, ShieldEllipsis, Vault } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Image from "next/image";
import Link from "next/link";

type PortalInfo = Awaited<ReturnType<typeof api.getBeneficiaryPortal>>;

function AccessContent() {
  const t = useTranslations("portal");
  const tc = useTranslations("common");
  const params = useSearchParams();
  const token = params.get("token") ?? "";

  const { data: branding } = useQuery({
    queryKey: ["branding"],
    queryFn: () => api.getBranding(),
    staleTime: Infinity,
  });
  const appName = branding?.app_name || DEFAULT_APP_NAME;

  type Step = "email" | "sent" | "loading_token" | "portal" | "error";
  const [step, setStep] = useState<Step>(token ? "loading_token" : "email");
  const [email, setEmail] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [portal, setPortal] = useState<PortalInfo | null>(null);

  useEffect(() => {
    if (!token) return;
    (async () => {
      try {
        const info = await api.getBeneficiaryPortal(token);
        setPortal(info);
        setStep("portal");
      } catch {
        setErrorMsg(t("access.invalidLink"));
        setStep("error");
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    try {
      await api.initiateBeneficiaryAccess(email.trim());
      setStep("sent");
    } catch (err) {
      setErrorMsg(err instanceof APIError ? err.message : tc("somethingWrong"));
      setStep("error");
    }
  }

  const isPortal = step === "portal";
  const isError = step === "error";
  const isDone = false;

  const iconBg = isError
    ? "bg-destructive/10"
    : isPortal
    ? "bg-blue-50"
    : "bg-blue-50";

  const icon = isError
    ? <AlertCircle className="w-5 h-5 text-destructive" />
    : isPortal
    ? <CheckCircle2 className="w-5 h-5 text-blue-600" />
    : <Vault className="w-5 h-5 text-blue-600" />;

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 py-12 bg-background overflow-y-auto">
      {/* Header */}
      <div className="mb-8 flex flex-col items-center gap-2">
        {branding?.app_name ? (
          <div className="flex items-center gap-2.5">
            <ShieldEllipsis className="h-6 w-6 text-primary" aria-hidden />
            <span className="text-xl font-semibold text-text-primary">{appName}</span>
          </div>
        ) : (
          <>
            <Image src={LOGO_SVG} alt="" width={80} height={80} className="rounded-xl" />
            <span className="text-3xl font-semibold text-text-primary">{appName}</span>
          </>
        )}
        <p className="text-base text-text-muted">{tc("tagline")}</p>
      </div>

      {/* Card */}
      <div className="w-full max-w-md bg-surface rounded-xl shadow-dialog border border-border p-8 space-y-6">
        <div className="flex items-center gap-3">
          <div className={`w-9 h-9 rounded-full ${iconBg} flex items-center justify-center flex-shrink-0`}>
            {icon}
          </div>
          <div>
            <h1 className="text-lg font-semibold text-text-primary">
              {isPortal ? t("access.welcome", { name: portal?.beneficiary_name ?? "" }) : t("access.title")}
            </h1>
            <p className="text-xs text-text-muted">{t("access.subtitle")}</p>
          </div>
        </div>

        {step === "email" && (
          <>
            <p className="text-sm text-text-secondary leading-relaxed">
              {t("access.intro")}
            </p>
            <form onSubmit={handleEmailSubmit} className="space-y-4">
              <Input
                label={t("access.emailLabel")}
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t("access.emailPlaceholder")}
              />
              <Button type="submit" className="w-full bg-green-50 hover:bg-green-100 text-green-700 border border-green-200 dark:bg-green-950/30 dark:hover:bg-green-950/50 dark:text-green-400 dark:border-green-700/50">
                {t("access.send")}
              </Button>
            </form>
          </>
        )}

        {step === "sent" && (
          <div className="space-y-2">
            <h2 className="text-base font-semibold text-text-primary">{t("access.sentTitle")}</h2>
            <p className="text-sm text-text-secondary leading-relaxed">
              {t("access.sentText")}
            </p>
          </div>
        )}

        {step === "loading_token" && (
          <p className="text-sm text-text-secondary">{t("access.verifying")}</p>
        )}

        {step === "portal" && portal && (
          <div className="space-y-4">
            <p className="text-sm text-text-secondary leading-relaxed">
              {t("access.listed", { count: portal.owners.length })}
            </p>

            <div className="space-y-3">
              {portal.owners.map((owner) => (
                <div
                  key={owner.beneficiary_id}
                  className="rounded-lg border border-border bg-background p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-text-primary">{owner.owner_display_name}</p>
                      <p className="text-xs text-text-muted mt-0.5">
                        {t("access.vaultCount", { count: owner.vault_count })}
                      </p>
                    </div>
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                      owner.email_confirmed
                        ? "bg-green-50 text-green-700"
                        : "bg-amber-50 text-amber-700"
                    }`}>
                      {owner.email_confirmed ? t("access.confirmed") : t("access.pending")}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {portal.owners.length === 0 && (
              <p className="text-sm text-text-muted text-center py-4">
                {t("access.none")}
              </p>
            )}
          </div>
        )}

        {step === "error" && (
          <div className="space-y-4">
            <p className="text-sm text-text-secondary leading-relaxed">{errorMsg}</p>
            <Button variant="outline" className="w-full" onClick={() => setStep("email")}>
              {t("access.startOver")}
            </Button>
          </div>
        )}
      </div>
      <LanguageSwitcher className="mt-6 print:hidden" />
      <SourceNotice className="mt-6" />
    </div>
  );
}

export default function AccessPage() {
  return (
    <Suspense>
      <AccessContent />
    </Suspense>
  );
}
