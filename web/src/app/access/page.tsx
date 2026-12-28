"use client";

import { PublicFrame } from "@/components/public-frame";
import { useTranslations } from "next-intl";
import { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { api, APIError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type PortalInfo = Awaited<ReturnType<typeof api.getBeneficiaryPortal>>;

function AccessContent() {
  const t = useTranslations("portal");
  const tc = useTranslations("common");
  const params = useSearchParams();
  const token = params.get("token") ?? "";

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

  const title = {
    email: t("access.title"),
    sent: t("access.sentTitle"),
    loading_token: t("access.title"),
    portal: t("access.welcome", { name: portal?.beneficiary_name ?? "" }),
    error: t("access.title"),
  }[step];

  return (
    <PublicFrame label={t("access.subtitle")}>
      <div className="mx-auto max-w-md">
        <h1 className="text-2xl font-bold text-text-primary [overflow-wrap:anywhere] sm:text-3xl">{title}</h1>

        {step === "email" && (
          <>
            <p className="mt-3 text-base text-text-secondary">{t("access.intro")}</p>
            <form onSubmit={handleEmailSubmit} className="mt-8 space-y-5">
              <Input
                label={t("access.emailLabel")}
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t("access.emailPlaceholder")}
              />
              <Button type="submit" size="lg" className="w-full">{t("access.send")}</Button>
            </form>
          </>
        )}

        {step === "sent" && (
          <p role="status" className="mt-3 text-base text-text-secondary">{t("access.sentText")}</p>
        )}

        {step === "loading_token" && (
          <p role="status" className="mt-3 text-base text-text-secondary">{t("access.verifying")}</p>
        )}

        {step === "portal" && portal && (portal.owners.length === 0 ? (
          <p className="mt-3 text-base text-text-secondary">{t("access.none")}</p>
        ) : (
          <>
            <p className="mt-3 text-base text-text-secondary">
              {t("access.listed", { count: portal.owners.length })}
            </p>
            <ul className="mt-8 divide-y divide-border rounded-lg border border-border bg-surface">
              {portal.owners.map((owner) => (
                <li key={owner.beneficiary_id} className="flex items-center justify-between gap-4 px-4 py-3.5">
                  <div className="min-w-0">
                    <p className="text-base font-semibold text-text-primary [overflow-wrap:anywhere]">{owner.owner_display_name}</p>
                    <p className="text-sm text-text-muted">{t("access.vaultCount", { count: owner.vault_count })}</p>
                  </div>
                  {owner.needs_confirmation && (
                    <span className={cn("text-right text-sm font-semibold", owner.email_confirmed ? "text-success-700" : "text-warning-700")}>
                      {owner.email_confirmed ? t("access.confirmed") : t("access.pending")}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </>
        ))}

        {step === "error" && (
          <>
            <p role="alert" className="mt-3 text-base text-text-primary">{errorMsg}</p>
            <Button variant="outline" size="lg" className="mt-8 w-full" onClick={() => setStep("email")}>
              {t("access.startOver")}
            </Button>
          </>
        )}
      </div>
    </PublicFrame>
  );
}

export default function AccessPage() {
  return (
    <Suspense>
      <AccessContent />
    </Suspense>
  );
}
