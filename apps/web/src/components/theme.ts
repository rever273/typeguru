/**
 * The colour theme: dark (the default) or light, kept in this browser. The page gets `data-theme` on <html>; the palette of each
 * theme is a set of named colours in styles/01-base.css. public/theme.js sets the saved theme before the first paint.
 */
/** in the order Settings lists them; the default is dark */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

const STORAGE_KEY = "tg_theme";
const EVENT = "tg:theme";
/** the browser's bar colour of each theme: the page background (--bg) */
const BAR_COLOR: Record<Theme, string> = { dark: "#0f1218", light: "#f3f5f9" };

export function readTheme(): Theme {
  try {
    return localStorage.getItem(STORAGE_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function applyTheme(theme: Theme = readTheme()): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", BAR_COLOR[theme]);
}

export function saveTheme(theme: Theme): void {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    /* unavailable */
  }
  applyTheme(theme);
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(EVENT, { detail: theme }));
}

/** follows the theme chosen anywhere on the page (the settings or the header menu) */
export function onThemeChange(listener: (theme: Theme) => void): () => void {
  const handle = (event: Event) => listener((event as CustomEvent<Theme>).detail);
  // a theme chosen in another tab of this site
  const handleStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    const theme = readTheme();
    applyTheme(theme);
    listener(theme);
  };
  window.addEventListener(EVENT, handle);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(EVENT, handle);
    window.removeEventListener("storage", handleStorage);
  };
}
