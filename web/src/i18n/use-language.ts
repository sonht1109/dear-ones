"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { LANGUAGE_COOKIE, LANGUAGE_COOKIE_MAX_AGE, type Language } from "./config";

/** The language of this browser. For a user who is logged in, the language of the account has priority. */
export function useLanguage(): [Language, (next: Language) => void] {
  const language = useLocale();
  const router = useRouter();
  const setLanguage = useCallback((next: Language) => {
    document.cookie = `${LANGUAGE_COOKIE}=${next}; path=/; max-age=${LANGUAGE_COOKIE_MAX_AGE}; samesite=lax`;
    router.refresh();
  }, [router]);
  return [language, setLanguage];
}
