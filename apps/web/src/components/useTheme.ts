import { useEffect, useState } from "react";
import { onThemeChange, readTheme, saveTheme, type Theme } from "./theme";

/** the current theme and a setter; every component using it follows a change made elsewhere */
export function useTheme(): [Theme, (theme: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(readTheme);
  useEffect(() => onThemeChange(setTheme), []);
  return [theme, saveTheme];
}
