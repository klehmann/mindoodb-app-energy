/**
 * Flat PrimeVue theme in Mindoo blue (Aura with square-ish corners and the colours of
 * Mindoo Vega's "Mindoo" preset) and the host theme mirrored onto `<html data-theme>`.
 */
import { definePreset } from "@primeuix/styled";
import Aura from "@primeuix/themes/aura";
import type { MindooDBAppHostTheme } from "mindoodb-app-sdk";

/** Mindoo blue, as the "Mindoo" preset of Mindoo Vega and Haven. */
const MINDOO_PRIMARY = {
  50: "#eef2ff",
  100: "#dce5ff",
  200: "#bfceff",
  300: "#98adff",
  400: "#6f88f6",
  500: "#4d67d9",
  600: "#354fb9",
  700: "#253c92",
  800: "#1f3a8a",
  900: "#182a63",
  950: "#0b1020",
} as const;

const LIGHT_SURFACE = {
  0: "#ffffff",
  50: "#ffffff",
  100: "#f4f6f8",
  200: "#e8eaee",
  300: "#d5d9e0",
  400: "#94a3b8",
  500: "#64748b",
  600: "#475569",
  700: "#334155",
  800: "#1e293b",
  900: "#0f172a",
  950: "#020617",
} as const;

const MINDOO_BUTTON = {
  color: "#1f3a8a",
  contrastColor: "#ffffff",
  hoverColor: "#243c8f",
  activeColor: "#182a63",
} as const;

export const ENERGY_THEME_PRESET = definePreset(Aura, {
  primitive: {
    borderRadius: { none: "0", xs: "1px", sm: "2px", md: "2px", lg: "3px", xl: "4px" },
  },
  semantic: {
    primary: MINDOO_PRIMARY,
    colorScheme: {
      light: {
        surface: LIGHT_SURFACE,
        primary: MINDOO_BUTTON,
        highlight: {
          background: "rgba(31, 58, 138, 0.12)",
          focusBackground: "rgba(31, 58, 138, 0.18)",
          color: "#17233b",
          focusColor: "#0b1020",
        },
      },
      dark: {
        primary: MINDOO_BUTTON,
        highlight: {
          background: "rgba(152, 173, 255, 0.16)",
          focusBackground: "rgba(152, 173, 255, 0.24)",
          color: "#f4f7fb",
          focusColor: "#ffffff",
        },
      },
    },
  },
});

export function applyHostTheme(theme: MindooDBAppHostTheme) {
  const root = document.documentElement;
  root.dataset.theme = theme.mode;
  // PrimeVue's dark mode follows this class (see `darkModeSelector` in main.ts).
  root.classList.toggle("energy-dark", theme.mode === "dark");
}
