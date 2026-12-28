import type { Language } from "./config";
import type { messages } from "./messages";

declare module "next-intl" {
  interface AppConfig {
    Locale: Language;
    Messages: (typeof messages)["en"];
  }
}
