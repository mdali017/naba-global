import { useState } from "react";
import { savePreference, type Theme } from "./preferences";

export function useTheme(initial: Theme) {
  const [theme, setTheme] = useState(initial);

  function toggle() {
    const next: Theme = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    savePreference("theme", next);
    setTheme(next);
  }

  return [theme, toggle] as const;
}
