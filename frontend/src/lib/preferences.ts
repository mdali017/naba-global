export const locales = ["en", "bn"] as const;
export type Locale = (typeof locales)[number];

export const themes = ["light", "dark"] as const;
export type Theme = (typeof themes)[number];

export type Preferences = { locale: Locale; theme: Theme; sidebarCollapsed: boolean };

export const preferenceCookies = {
  locale: "naba_locale",
  theme: "naba_theme",
  sidebar: "naba_sidebar",
} as const;

export function parsePreferences(
  read: (cookieName: string) => string | undefined,
): Preferences {
  const locale = read(preferenceCookies.locale);
  const theme = read(preferenceCookies.theme);

  return {
    locale: locales.find((item) => item === locale) ?? "en",
    theme: themes.find((item) => item === theme) ?? "light",
    sidebarCollapsed: read(preferenceCookies.sidebar) === "collapsed",
  };
}

/** Browser only. Kept in a cookie so the server renders the right theme and language at once. */
export function savePreference(name: keyof typeof preferenceCookies, value: string) {
  const oneYear = 60 * 60 * 24 * 365;
  document.cookie = `${preferenceCookies[name]}=${value}; path=/; max-age=${oneYear}; samesite=lax`;
}
