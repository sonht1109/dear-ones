"use client";

import { useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { CheckCircle2, XCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, APIError } from "@/lib/api";

export default function CheckInPage() {
  return (
    <Suspense>
      <CheckInContent />
    </Suspense>
  );
}

function CheckInContent() {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const [status, setStatus] = useState<"confirm" | "loading" | "success" | "error">(token ? "confirm" : "error");
  const [errorMsg, setErrorMsg] = useState("");

  // Mail programs open links to scan them, so only a click may count as a check-in.
  const checkIn = async () => {
    setStatus("loading");
    try {
      await api.checkInByEmail(token ?? "");
      setStatus("success");
    } catch (err) {
      setErrorMsg(err instanceof APIError ? err.message : tc("somethingWrong"));
      setStatus("error");
    }
  };

  return (
    <div className="text-center space-y-4">
      {status === "confirm" && (
        <>
          <h1 className="text-xl font-semibold text-text-primary">{t("checkin.title")}</h1>
          <p className="text-sm text-text-secondary">
            {t("checkin.intro")}
          </p>
          <Button className="w-full mt-2" onClick={checkIn}>{t("checkin.submit")}</Button>
        </>
      )}

      {status === "loading" && (
        <>
          <Loader2 className="h-10 w-10 text-primary animate-spin mx-auto" />
          <p className="text-sm text-text-secondary">{t("checkin.loading")}</p>
        </>
      )}

      {status === "success" && (
        <>
          <CheckCircle2 className="h-12 w-12 text-success-600 mx-auto" />
          <h1 className="text-xl font-semibold text-text-primary">{t("checkin.doneTitle")}</h1>
          <p className="text-sm text-text-secondary">
            {t("checkin.doneText")}
          </p>
          <Button asChild className="w-full mt-2">
            <Link href="/dashboard">{t("goToDashboard")}</Link>
          </Button>
        </>
      )}

      {status === "error" && (
        <>
          <XCircle className="h-12 w-12 text-destructive mx-auto" />
          <h1 className="text-xl font-semibold text-text-primary">{t("checkin.failedTitle")}</h1>
          <p className="text-sm text-text-secondary">
            {t("checkin.failedText", { error: errorMsg || t("checkin.incomplete") })}
          </p>
          <Button asChild variant="outline" className="w-full mt-2">
            <Link href="/dashboard">{t("goToDashboard")}</Link>
          </Button>
        </>
      )}
    </div>
  );
}
