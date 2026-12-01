import { useEffect, useState } from 'react';

/** localStorage key for the chosen theme. */
export const THEME_KEY = 'territory-run-theme';

/** Older key still read and written so earlier visitors keep their choice. */
export const LEGACY_THEME_KEY = 'theme';

/** Supported themes. */
export const THEMES = Object.freeze({ DARK: 'dark', LIGHT: 'light' });

/** Theme used when nothing valid is stored. */
export const DEFAULT_THEME = THEMES.DARK;

/**
 * Reads the stored theme.
 * @returns {'dark'|'light'} Stored value from either key, or DEFAULT_THEME when missing, invalid or
 *   when storage is blocked.
 */
export function getStoredTheme() {
  try {
    const stored = localStorage.getItem(THEME_KEY) || localStorage.getItem(LEGACY_THEME_KEY);
    if (stored === THEMES.LIGHT || stored === THEMES.DARK) return stored;
  } catch {
    // Storage blocked (private mode, sandboxed frame): fall back to the default.
  }
  return DEFAULT_THEME;
}

/**
 * Theme state mirrored to `<html data-theme>`, `color-scheme` and localStorage.
 * @returns {{theme:string, setTheme:Function, toggleTheme:() => void, isDark:boolean}} A failed storage
 *   write is ignored; the theme still applies for this visit.
 */
export function useTheme() {
  const [theme, setTheme] = useState(getStoredTheme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.colorScheme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
      localStorage.setItem(LEGACY_THEME_KEY, theme);
    } catch {
      // Storage blocked: the choice lasts for this visit only.
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === THEMES.DARK ? THEMES.LIGHT : THEMES.DARK));
  };

  return { theme, setTheme, toggleTheme, isDark: theme === THEMES.DARK };
}
