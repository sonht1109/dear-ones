"use client";

import { useEffect, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { PublicTitle } from "@/components/public-frame";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";

export default function ConfirmEmailChangePage() {
  return (
    <Suspense>
      <ConfirmEmailChangeContent />
    </Suspense>
  );
}

function ConfirmEmailChangeContent() {
  const t = useTranslations("auth");
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");

  useEffect(() => {
    if (!token) {
      setStatus("error");
      return;
    }
    api.confirmEmailChange(token)
      .then(() => setStatus("success"))
      .catch(() => setStatus("error"));
  }, [token]);

  if (status === "loading") {
    return <PublicTitle role="status" title={t("emailChange.loading")} />;
  }

  const done = status === "success";
  return (
    <>
      <PublicTitle role={done ? "status" : "alert"} title={done ? t("emailChange.doneTitle") : t("emailChange.failedTitle")}>
        {done ? t("emailChange.doneText") : t("emailChange.failedText")}
      </PublicTitle>
      <Button asChild size="lg" variant={done ? "default" : "outline"} className="mt-8 w-full">
        <Link href={done ? "/dashboard" : "/settings"}>{done ? t("goToDashboard") : t("emailChange.backToSettings")}</Link>
      </Button>
    </>
  );
}
