"use client";

import { SourceNotice } from "@/components/source-notice";
import { LanguageSwitcher } from "@/components/language-switcher";
import { useTranslations } from "next-intl";
import { DEFAULT_APP_NAME } from "@/lib/brand";
import { useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api, APIError } from "@/lib/api";
import { ShieldOff, ShieldCheck, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

function AbortContent() {
  const t = useTranslations("portal");
  const tc = useTranslations("common");
  const params = useSearchParams();
  const token = params.get("token") ?? "";

  const [state, setState] = useState<"confirm" | "loading" | "success" | "error">("confirm");
  const [errorMsg, setErrorMsg] = useState("");

  const { data: branding } = useQuery({
    queryKey: ["branding"],
    queryFn: () => api.getBranding(),
    staleTime: Infinity,
  });
  const appName = branding?.app_name || DEFAULT_APP_NAME;

  async function handleAbort() {
    if (!token) {
      setState("error");
      setErrorMsg(t("abort.noToken"));
      return;
    }
    setState("loading");
    try {
      await api.abortByToken(token);
      setState("success");
    } catch (err) {
      setState("error");
      setErrorMsg(err instanceof APIError ? err.message : tc("somethingWrong"));
    }
  }

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-6 p-6">
      <div className="w-full max-w-md bg-surface rounded-2xl shadow-sm border border-border p-8 space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
            {state === "success"
              ? <ShieldCheck className="w-5 h-5 text-green-600" />
              : state === "error"
              ? <AlertCircle className="w-5 h-5 text-destructive" />
              : <ShieldOff className="w-5 h-5 text-primary" />}
          </div>
          <h1 className="text-lg font-semibold text-text-primary">{appName}</h1>
        </div>

        {state === "confirm" && (
          <>
            <div className="space-y-2">
              <h2 className="text-xl font-semibold text-text-primary">{t("abort.title")}</h2>
              <p className="text-sm text-text-secondary leading-relaxed">
                {t("abort.intro")}
              </p>
              <p className="text-sm text-text-secondary leading-relaxed">
                {t("abort.onlyIfSafe")}
              </p>
            </div>
            <Button className="w-full" onClick={handleAbort}>
              {t("abort.submit")}
            </Button>
          </>
        )}

        {state === "loading" && (
          <div className="space-y-2">
            <h2 className="text-xl font-semibold text-text-primary">{t("abort.loading")}</h2>
            <p className="text-sm text-text-secondary">{t("abort.wait")}</p>
          </div>
        )}

        {state === "success" && (
          <div className="space-y-2">
            <h2 className="text-xl font-semibold text-text-primary">{t("abort.doneTitle")}</h2>
            <p className="text-sm text-text-secondary leading-relaxed">
              {t("abort.doneText")}
            </p>
          </div>
        )}

        {state === "error" && (
          <div className="space-y-2">
            <h2 className="text-xl font-semibold text-text-primary">{t("linkUnavailable")}</h2>
            <p className="text-sm text-text-secondary leading-relaxed">{errorMsg}</p>
            <p className="text-sm text-text-muted">
              {t("abort.reasons")}
            </p>
          </div>
        )}

        <div className="flex justify-center print:hidden">
          <LanguageSwitcher />
        </div>
      </div>
      <SourceNotice className="mt-6" />
    </div>
  );
}

export default function AbortPage() {
  return (
    <Suspense>
      <AbortContent />
    </Suspense>
  );
}
