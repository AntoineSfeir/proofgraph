/**
 * Theme registry. Neutrals vary per theme; the accent trio keeps its
 * semantic roles (proof / select / focus) and every trio is CVD-validated
 * against its theme's surfaces. The attribute lives on <html> so the CSS
 * cascade reskins everything, and index.html applies the stored choice
 * before first paint to avoid a flash.
 */

export const THEME_KEY = "dianoia-theme";

export interface ThemeMeta {
  id: string;
  label: string;
  /** Swatch preview colors: surface + the accent trio. */
  surface: string;
  accents: [string, string, string];
}

export const THEMES: ThemeMeta[] = [
  {
    id: "graphite",
    label: "graphite",
    surface: "#11141a",
    accents: ["#10b981", "#d97706", "#0ea5e9"],
  },
  {
    id: "midnight",
    label: "midnight",
    surface: "#0e1526",
    accents: ["#10b981", "#d97706", "#0ea5e9"],
  },
  {
    id: "dusk",
    label: "dusk",
    surface: "#171412",
    accents: ["#10b981", "#d97706", "#0ea5e9"],
  },
  {
    id: "porcelain",
    label: "porcelain",
    surface: "#fbfaf8",
    accents: ["#047857", "#b45309", "#0369a1"],
  },
];

export function storedTheme(): string {
  const t = localStorage.getItem(THEME_KEY);
  return t && THEMES.some((m) => m.id === t) ? t : "graphite";
}

export function applyTheme(id: string): void {
  if (id === "graphite") {
    document.documentElement.removeAttribute("data-theme");
  } else {
    document.documentElement.setAttribute("data-theme", id);
  }
  localStorage.setItem(THEME_KEY, id);
}

export interface ThemeColorSet {
  bg: string;
  surface: string;
  raised: string;
  line: string;
  fg: string;
  muted: string;
  dim: string;
  proof: string;
  select: string;
  focus: string;
}

/** Read the live values of the semantic color tokens (canvas needs real hex/rgb). */
export function themeColors(): ThemeColorSet {
  const cs = getComputedStyle(document.documentElement);
  const read = (name: string) => cs.getPropertyValue(name).trim();
  return {
    bg: read("--color-bg"),
    surface: read("--color-surface"),
    raised: read("--color-raised"),
    line: read("--color-line"),
    fg: read("--color-fg"),
    muted: read("--color-muted"),
    dim: read("--color-dim"),
    proof: read("--color-proof"),
    select: read("--color-select"),
    focus: read("--color-focus"),
  };
}
