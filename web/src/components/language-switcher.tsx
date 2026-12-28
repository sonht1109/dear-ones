"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "@/components/ui/toaster";
import { LANGUAGE_NAMES, LANGUAGES, type Language } from "@/i18n/config";
import { useLanguage } from "@/i18n/use-language";
import { api, APIError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/auth";

export function LanguageSwitcher({ className }: { className?: string }) {
  const t = useTranslations("common");
  const [language, setLanguage] = useLanguage();
  const user = useAuthStore((s) => s.user);
  const [saving, setSaving] = useState(false);

  async function change(next: Language) {
    if (next === language || saving) return;
    if (user) {
      setSaving(true);
      try {
        useAuthStore.setState({ user: await api.updateMe({ language: next }) });
      } catch (err) {
        toast({ title: err instanceof APIError ? err.message : t("somethingWrong"), variant: "destructive" });
        return;
      } finally {
        setSaving(false);
      }
    }
    setLanguage(next);
  }

  return (
    <div role="group" aria-label={t("language")} className={cn("inline-flex rounded-md border border-border bg-surface p-0.5 text-xs", className)}>
      {LANGUAGES.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={l === language}
          disabled={saving}
          onClick={() => change(l)}
          className={cn(
            "rounded px-2.5 py-1 font-medium transition-colors",
            l === language ? "bg-primary/10 text-primary" : "text-text-muted hover:text-text-primary"
          )}
        >
          {LANGUAGE_NAMES[l]}
        </button>
      ))}
    </div>
  );
}

/** Selects the language of the emails to another person. */
export function LanguageSelect({ label, hint, value, onChange }: {
  label: string;
  hint?: string;
  value: Language;
  onChange: (next: Language) => void;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-text-primary">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as Language)}
        className="h-10 w-full rounded-md border border-border bg-surface px-3 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary"
      >
        {LANGUAGES.map((l) => <option key={l} value={l}>{LANGUAGE_NAMES[l]}</option>)}
      </select>
      {hint && <span className="text-xs text-text-muted">{hint}</span>}
    </label>
  );
}
