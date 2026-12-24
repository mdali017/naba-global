import type en from "../messages/en.json";
import type { Locale } from "../lib/preferences";

declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: typeof en;
  }
}
