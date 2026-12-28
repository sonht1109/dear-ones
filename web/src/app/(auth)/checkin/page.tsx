"use client";

import { useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { PublicTitle } from "@/components/public-frame";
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

  if (status === "confirm" || status === "loading") {
    return (
      <>
        <PublicTitle title={t("checkin.title")}>{t("checkin.intro")}</PublicTitle>
        <Button size="lg" className="mt-8 w-full" loading={status === "loading"} onClick={checkIn}>
          {status === "loading" ? t("checkin.loading") : t("checkin.submit")}
        </Button>
      </>
    );
  }

  const done = status === "success";
  return (
    <>
      <PublicTitle role={done ? "status" : "alert"} title={done ? t("checkin.doneTitle") : t("checkin.failedTitle")}>
        {done ? t("checkin.doneText") : t("checkin.failedText", { error: errorMsg || t("checkin.incomplete") })}
      </PublicTitle>
      <Button asChild size="lg" variant={done ? "default" : "outline"} className="mt-8 w-full">
        <Link href="/dashboard">{t("goToDashboard")}</Link>
      </Button>
    </>
  );
}
