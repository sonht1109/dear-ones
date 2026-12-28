import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { LANGUAGE_COOKIE, pickLanguage } from "./config";
import { messages } from "./messages";

export default getRequestConfig(async () => {
  const saved = (await cookies()).get(LANGUAGE_COOKIE)?.value;
  const locale = pickLanguage(saved, (await headers()).get("accept-language"));
  return { locale, messages: messages[locale] };
});
