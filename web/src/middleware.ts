import { NextResponse, type NextRequest } from "next/server";
import { isLanguage, LANGUAGE_COOKIE, LANGUAGE_COOKIE_MAX_AGE } from "@/i18n/config";

/**
 * Links in emails have a "lang" value, so that the page has the same language as the email.
 * The redirect removes the value, because it would select the old language again after a change.
 */
export function middleware(request: NextRequest) {
  const url = request.nextUrl.clone();
  const language = url.searchParams.get("lang");
  url.searchParams.delete("lang");
  const response = NextResponse.redirect(url);
  if (isLanguage(language)) {
    response.cookies.set(LANGUAGE_COOKIE, language, { path: "/", maxAge: LANGUAGE_COOKIE_MAX_AGE, sameSite: "lax" });
  }
  return response;
}

export const config = {
  matcher: [{ source: "/((?!api|_next).*)", has: [{ type: "query", key: "lang" }] }],
};
