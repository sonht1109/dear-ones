// The server has the same list in api/internal/services/language.go.
export const LANGUAGES = ["en", "vi"] as const;
export type Language = (typeof LANGUAGES)[number];

export const DEFAULT_LANGUAGE: Language = "en";
export const LANGUAGE_NAMES: Record<Language, string> = { en: "English", vi: "Tiếng Việt" };

export const LANGUAGE_COOKIE = "dearones-lang";
export const LANGUAGE_COOKIE_MAX_AGE = 365 * 24 * 60 * 60;

export function isLanguage(value: unknown): value is Language {
  return LANGUAGES.includes(value as Language);
}

/** Pages from emails to recipients and trusted contacts. The browser can have the login of another person, such as the owner. */
export function isRecipientPage(path: string): boolean {
  return /^\/(portal|access|abort)(\/|$)/.test(path);
}

/** Prefers the saved choice, then the languages of the browser. */
export function pickLanguage(saved: string | undefined, acceptLanguage: string | null): Language {
  if (isLanguage(saved)) return saved;
  const wanted = (acceptLanguage ?? "").split(",").map((tag) => tag.trim().slice(0, 2).toLowerCase());
  return wanted.find(isLanguage) ?? DEFAULT_LANGUAGE;
}
