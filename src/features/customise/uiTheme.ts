import { userMessage } from "../../services/errors";
import { createContext, useLayoutEffect, useEffect } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

export type UiTheme = "light" | "dark";
export const UiThemeContext = createContext<UiTheme>("light");
export function uiTheme(value: unknown): UiTheme {
  return value === "dark" ? "dark" : "light";
}

export function interfaceTheme(settings: Record<string, unknown>): UiTheme {
  return settings.ui_palette === "minimal"
    ? uiTheme(settings.ui_theme)
    : "light";
}

// Serialise native requests so a rapid toggle cannot leave the title bar behind.
let nativeThemeRequest: Promise<void> = Promise.resolve();
export function useUiTheme(theme: UiTheme, onError: (message: string) => void) {
  useLayoutEffect(() => {
    document.documentElement.dataset.uiTheme = theme;
    return () => {
      delete document.documentElement.dataset.uiTheme;
    };
  }, [theme]);
  useEffect(() => {
    if (!isTauri()) return;
    nativeThemeRequest = nativeThemeRequest
      .then(() => getCurrentWindow().setTheme(theme))
      .catch((error: unknown) => {
        onError(`Could not change the window theme: ${userMessage(error)}`);
      });
  }, [theme, onError]);
}
