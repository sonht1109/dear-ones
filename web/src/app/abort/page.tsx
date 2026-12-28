"use client";

import { RecipientFrame } from "@/components/recipient-frame";
import { useTranslations } from "next-intl";
import { useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { api, APIError } from "@/lib/api";
import { Button } from "@/components/ui/button";

function AbortContent() {
  const t = useTranslations("portal");
  const tc = useTranslations("common");
  const params = useSearchParams();
  const token = params.get("token") ?? "";

  const [state, setState] = useState<"confirm" | "loading" | "success" | "error">("confirm");
  const [errorMsg, setErrorMsg] = useState("");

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

  const title = {
    confirm: t("abort.title"),
    loading: t("abort.loading"),
    success: t("abort.doneTitle"),
    error: t("linkUnavailable"),
  }[state];

  return (
    <RecipientFrame>
      <div className="mx-auto max-w-md" aria-live="polite">
        <h1 className="text-2xl font-bold text-text-primary sm:text-3xl">{title}</h1>

        {state === "confirm" && (
          <>
            <p className="mt-3 text-base text-text-secondary">{t("abort.intro")}</p>
            <p className="mt-3 text-base font-semibold text-text-primary">{t("abort.onlyIfSafe")}</p>
            <Button size="lg" className="mt-8 w-full" onClick={handleAbort}>{t("abort.submit")}</Button>
          </>
        )}

        {state === "loading" && <p className="mt-3 text-base text-text-secondary">{t("abort.wait")}</p>}

        {state === "success" && <p className="mt-3 text-base text-text-secondary">{t("abort.doneText")}</p>}

        {state === "error" && (
          <>
            <p className="mt-3 text-base text-text-primary">{errorMsg}</p>
            <p className="mt-3 text-base text-text-secondary">{t("abort.reasons")}</p>
          </>
        )}
      </div>
    </RecipientFrame>
  );
}

export default function AbortPage() {
  return (
    <Suspense>
      <AbortContent />
    </Suspense>
  );
}
