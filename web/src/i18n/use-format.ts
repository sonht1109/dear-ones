"use client";

import { useMemo } from "react";
import { format, formatDistanceToNow } from "date-fns";
import { vi } from "date-fns/locale/vi";
import { useLocale, useTranslations } from "next-intl";

type DateValue = string | null | undefined;

const PATTERNS = {
  en: { date: "MMMM d, yyyy", dateTime: "MMM d, yyyy 'at' h:mm a", hour: "h:mm a" },
  vi: { date: "d 'tháng' M, yyyy", dateTime: "HH:mm, d 'tháng' M, yyyy", hour: "HH:mm" },
};

/** Dates and times in the language of the user. */
export function useFormat() {
  const language = useLocale();
  const t = useTranslations("common.time");
  return useMemo(() => {
    const pattern = PATTERNS[language];
    const locale = language === "vi" ? vi : undefined;
    /** 36 → "1 day 12 hours". Empty for less than one day. */
    const formatHoursAsDays = (hours: number): string => {
      if (!Number.isInteger(hours) || hours < 24) return "";
      const days = t("days", { days: Math.floor(hours / 24) });
      return hours % 24 ? `${days} ${t("fullHours", { hours: hours % 24 })}` : days;
    };
    return {
      formatHoursAsDays,
      /** 3 → "3 hours", 48 → "48 hours (2 days)". */
      formatHours: (hours: number): string => {
        const days = formatHoursAsDays(hours);
        return t("fullHours", { hours }) + (days && ` (${days})`);
      },
      formatRelativeDate: (date: DateValue): string =>
        date ? formatDistanceToNow(new Date(date), { addSuffix: true, locale }) : t("never"),
      formatDate: (date: DateValue): string => (date ? format(new Date(date), pattern.date) : "—"),
      formatDateTime: (date: DateValue): string => (date ? format(new Date(date), pattern.dateTime) : "—"),
      /** Formats an hour (0–23), e.g. 9 → "9:00 AM". */
      formatHour: (hour: number): string => format(new Date(2000, 0, 1, hour), pattern.hour),
      /** Returns "Xh Ym" when < 24h remaining, "X days" otherwise. Returns "overdue" if past. */
      formatDeadlineCountdown: (date: DateValue): string => {
        if (!date) return "—";
        const diffMs = new Date(date).getTime() - Date.now();
        if (diffMs < 0) return t("overdue");
        const totalMinutes = Math.floor(diffMs / 60000);
        const hours = Math.floor(totalMinutes / 60);
        const minutes = totalMinutes % 60;
        if (hours < 1) return t("minutes", { minutes });
        if (hours < 24) return minutes > 0 ? t("hoursMinutes", { hours, minutes }) : t("hours", { hours });
        return t("days", { days: Math.ceil(diffMs / (1000 * 60 * 60 * 24)) });
      },
    };
  }, [language, t]);
}
