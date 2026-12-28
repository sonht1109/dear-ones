"use client";

import { PublicFrame } from "@/components/public-frame";
import { useTranslations } from "next-intl";
import { useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { api, APIError } from "@/lib/api";
import { Button } from "@/components/ui/button";

function ConfirmContent() {
  const t = useTranslations("portal");
  const tc = useTranslations("common");
  const token = useSearchParams().get("token") ?? "";
  const [state, setState] = useState<"confirm" | "loading" | "success" | "error">("confirm");
  const [errorMsg, setErrorMsg] = useState("");

  // Some mail programs open all links, so only the button confirms.
  async function handleConfirm() {
    if (!token) {
      setState("error");
      setErrorMsg(t("abort.noToken"));
      return;
    }
    setState("loading");
    try {
      await api.confirmBeneficiaryEmail(token);
      setState("success");
    } catch (err) {
      setState("error");
      setErrorMsg(err instanceof APIError ? err.message : tc("somethingWrong"));
    }
  }

  const title = {
    confirm: t("confirm.title"),
    loading: t("confirm.title"),
    success: t("confirm.doneTitle"),
    error: t("linkUnavailable"),
  }[state];

  return (
    <PublicFrame>
      <div className="mx-auto max-w-md" aria-live="polite">
        <h1 className="text-2xl font-bold text-text-primary sm:text-3xl">{title}</h1>

        {(state === "confirm" || state === "loading") && (
          <>
            <p className="mt-3 text-base text-text-secondary">{t("confirm.intro")}</p>
            <Button size="lg" className="mt-8 w-full" loading={state === "loading"} onClick={handleConfirm}>
              {state === "loading" ? t("confirm.loading") : t("confirm.submit")}
            </Button>
          </>
        )}

        {state === "success" && <p className="mt-3 text-base text-text-secondary">{t("confirm.doneText")}</p>}

        {state === "error" && (
          <>
            <p className="mt-3 text-base text-text-primary">{errorMsg}</p>
            <p className="mt-3 text-base text-text-secondary">{t("confirm.reasons")}</p>
          </>
        )}
      </div>
    </PublicFrame>
  );
}

export default function ConfirmPage() {
  return (
    <Suspense>
      <ConfirmContent />
    </Suspense>
  );
}
