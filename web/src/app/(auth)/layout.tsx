"use client";

import { useTranslations } from "next-intl";
import { PublicFrame, useAppName } from "@/components/public-frame";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const t = useTranslations("common");
  const { appName } = useAppName();

  return (
    <PublicFrame
      label={<span className="hidden sm:inline">{t("tagline")}</span>}
      footer={t("disclaimer", { appName })}
    >
      <div className="mx-auto max-w-md">{children}</div>
    </PublicFrame>
  );
}
