// De ingebouwde thema's (docs/themes.md). Zonder React: ook de layouts en de controles
// (scripts/verify-themes.ts) gebruiken dit. De thema's "in de geest van" een andere DAW
// hebben een eigen naam, nooit de merknaam: we bouwen het gevoel na met onze eigen
// tekening, geen kopie van een merk.

import { contrast, mix, themeCss, type Theme, type TokenName } from "./themeClean";
import { DEFAULT_LOOK, type Look } from "./look";

const T = (id: string, name: string, mode: Theme["mode"], tokens: Theme["tokens"] = {}): Theme => ({ v: 1, id, name, mode, tokens, builtIn: true });

export const DEFAULT_THEME = T("ohmydaw-dark", "OhMyDAW Dark", "dark");

/** Een ingebouwd thema met de DAW waar het op lijkt (alleen als uitleg in de kiezer) en zijn uiterlijk. */
export interface BuiltInTheme extends Theme {
  like?: string;
  look?: Look;
}

/**
 * De paletten uit het onderzoek (docs/themes.md, per DAW de bronnen). Ableton en REAPER komen uit
 * hun eigen themabestanden, de rest is geschat van schermafdrukken.
 */
interface DawPalette {
  id: string;
  name: string;
  like: string;
  mode: Theme["mode"];
  look: Partial<Look>;
  p: Record<"bg" | "panel" | "raised" | "timeline" | "header" | "headerSel" | "line" | "ink" | "ink2" | "ink3" | "accent" | "selection" | "playhead" | "gridBar" | "gridBeat" | "rec" | "solo" | "mute" | "input" | "meterLo" | "meterMid" | "meterHi", string>;
}
const DAW: DawPalette[] = [
  { id: "session-grey", name: "Session Grey", like: "Ableton Live", mode: "dark", look: { clips: "fill", velocity: "shade", density: "compact", buttons: "square", selection: "strong" },
    p: { bg: "#2a2a2a", panel: "#363636", raised: "#464646", timeline: "#242424", header: "#363636", headerSel: "#b0ddeb", line: "#1e1e1e", ink: "#b5b5b5", ink2: "#919191", ink3: "#757575", accent: "#ffad56", selection: "#b0ddeb", playhead: "#d0d0d0", gridBar: "#1c1c1c", gridBeat: "#2c2c2c", rec: "#ff5559", solo: "#03c3d5", mute: "#ffad56", input: "#ffad56", meterLo: "#00f758", meterMid: "#ffd100", meterHi: "#ff0a0a" } },
  { id: "session-light", name: "Session Light", like: "Ableton Live", mode: "light", look: { clips: "fill", velocity: "shade", density: "compact", buttons: "square", selection: "strong" },
    p: { bg: "#818181", panel: "#a5a5a5", raised: "#bcbcbc", timeline: "#6e6e6e", header: "#a5a5a5", headerSel: "#cdf8ff", line: "#5b5b5b", ink: "#121212", ink2: "#3d3d3d", ink3: "#6e6e6e", accent: "#ffb901", selection: "#cdf8ff", playhead: "#121212", gridBar: "#5e5e5e", gridBeat: "#676767", rec: "#ff595f", solo: "#00eeff", mute: "#ffb901", input: "#ffb901", meterLo: "#00f758", meterMid: "#ffd100", meterHi: "#ff0a0a" } },
  { id: "workshop-dark", name: "Workshop Dark", like: "REAPER", mode: "dark", look: { clips: "fill", velocity: "shade", density: "compact", buttons: "square" },
    p: { bg: "#333333", panel: "#3c3c3c", raised: "#4a4a4a", timeline: "#454545", header: "#424242", headerSel: "#818989", line: "#2a2a2a", ink: "#c8c8c8", ink2: "#8c8c8c", ink3: "#6f6f6f", accent: "#1abc98", selection: "#6a6a6a", playhead: "#efc852", gridBar: "#111111", gridBeat: "#2e2e2e", rec: "#d23c3c", solo: "#e0c341", mute: "#d24b3c", input: "#5cb85c", meterLo: "#00bfbf", meterMid: "#00fe95", meterHi: "#bb2500" } },
  { id: "workshop-light", name: "Workshop Light", like: "REAPER 5", mode: "light", look: { clips: "fill", velocity: "shade", density: "compact", buttons: "square" },
    p: { bg: "#b4b8b8", panel: "#c4c6c6", raised: "#d6d8d8", timeline: "#bec0c0", header: "#b8bcbc", headerSel: "#e6e8e8", line: "#8e9494", ink: "#202424", ink2: "#4a5050", ink3: "#7e8484", accent: "#2f8f7f", selection: "#e8eaea", playhead: "#101010", gridBar: "#7a7e7e", gridBeat: "#a4a8a8", rec: "#c83030", solo: "#d4b430", mute: "#c84030", input: "#3f9f3f", meterLo: "#00a8a8", meterMid: "#00d890", meterHi: "#bb2500" } },
  { id: "classic-pro-dark", name: "Classic Pro Dark", like: "Pro Tools", mode: "dark", look: { clips: "fill", velocity: "shade", density: "compact", buttons: "square" },
    p: { bg: "#232323", panel: "#2c2c2c", raised: "#3a3a3a", timeline: "#343434", header: "#2b2b2b", headerSel: "#d6d6d6", line: "#1a1a1a", ink: "#d8d8d8", ink2: "#9a9a9a", ink3: "#5e5e5e", accent: "#4a8fe0", selection: "#3f6fb5", playhead: "#f2f2f2", gridBar: "#5a5a5a", gridBeat: "#444444", rec: "#e0383c", solo: "#d8e03a", mute: "#f0a030", input: "#5cc95c", meterLo: "#34c934", meterMid: "#e6d22e", meterHi: "#e53030" } },
  { id: "classic-pro", name: "Classic Pro", like: "Pro Tools Classic", mode: "light", look: { clips: "fill", velocity: "shade", density: "compact", buttons: "square" },
    p: { bg: "#a9a9a9", panel: "#bdbdbd", raised: "#d4d4d4", timeline: "#b9b9b9", header: "#c4c4c4", headerSel: "#ffffff", line: "#8c8c8c", ink: "#111111", ink2: "#4a4a4a", ink3: "#8a8a8a", accent: "#2f6fc9", selection: "#4a5f8a", playhead: "#000000", gridBar: "#7a7a7a", gridBeat: "#9a9a9a", rec: "#d82b2b", solo: "#e0e83c", mute: "#f09a28", input: "#4dbb4d", meterLo: "#34c934", meterMid: "#e6d22e", meterHi: "#e53030" } },
  { id: "aluminium", name: "Aluminium", like: "Logic Pro", mode: "dark", look: { clips: "bar", velocity: "shade", density: "normal", buttons: "square", playhead: "head" },
    p: { bg: "#1c1c1e", panel: "#2a2a2c", raised: "#3c3c3e", timeline: "#2b2b2b", header: "#3a3a3a", headerSel: "#575757", line: "#151515", ink: "#e6e6e6", ink2: "#a0a0a0", ink3: "#636363", accent: "#3b9bff", selection: "#5a5a5a", playhead: "#ffffff", gridBar: "#3f3f3f", gridBeat: "#333333", rec: "#ff3b30", solo: "#f5c400", mute: "#3aa0f0", input: "#f39a1c", meterLo: "#3fd04a", meterMid: "#f2d33a", meterHi: "#ff3b30" } },
  { id: "console-dark", name: "Console Dark", like: "Cubase", mode: "dark", look: { clips: "fill", velocity: "shade", density: "compact", buttons: "square" },
    p: { bg: "#121212", panel: "#252525", raised: "#363636", timeline: "#2c2c2c", header: "#2f2f2f", headerSel: "#4a4f57", line: "#1a1a1a", ink: "#e0e0e0", ink2: "#9a9a9a", ink3: "#5e5e5e", accent: "#3c8fe0", selection: "#4f7fbf", playhead: "#ffffff", gridBar: "#4a4a4a", gridBeat: "#363636", rec: "#e2352d", solo: "#e2352d", mute: "#e8c034", input: "#f08a24", meterLo: "#35c14c", meterMid: "#e8d23a", meterHi: "#e5352d" } },
  { id: "slate-dark", name: "Slate Dark", like: "Studio One", mode: "dark", look: { clips: "fill", velocity: "shade", density: "normal", buttons: "square", playhead: "head" },
    p: { bg: "#24272b", panel: "#2e3237", raised: "#3b4047", timeline: "#2a2e33", header: "#33383e", headerSel: "#4a5462", line: "#1b1e21", ink: "#e3e6ea", ink2: "#9aa3ad", ink3: "#5f666e", accent: "#2f8fea", selection: "#3c7dd0", playhead: "#ffffff", gridBar: "#41474e", gridBeat: "#33383e", rec: "#e63b3b", solo: "#f2c230", mute: "#3b8ee6", input: "#3fb3e3", meterLo: "#38c45a", meterMid: "#e8d03a", meterHi: "#e8443a" } },
  { id: "slate-light", name: "Slate Light", like: "Studio One", mode: "light", look: { clips: "fill", velocity: "shade", density: "normal", buttons: "square", playhead: "head" },
    p: { bg: "#c9ccd0", panel: "#d7dade", raised: "#e6e8eb", timeline: "#dfe2e6", header: "#e1e4e8", headerSel: "#b9c6d8", line: "#a9aeb5", ink: "#15181b", ink2: "#4c535b", ink3: "#8f959c", accent: "#1f7ad6", selection: "#9fbde6", playhead: "#111111", gridBar: "#b5bac0", gridBeat: "#c8ccd1", rec: "#e63b3b", solo: "#e6b31e", mute: "#2f80d8", input: "#2aa2d6", meterLo: "#38c45a", meterMid: "#e8d03a", meterHi: "#e8443a" } },
  { id: "pattern-dark", name: "Pattern Dark", like: "FL Studio", mode: "dark", look: { clips: "bar", velocity: "shade", density: "normal", buttons: "round" },
    p: { bg: "#262c31", panel: "#313940", raised: "#434c55", timeline: "#343e45", header: "#3b444c", headerSel: "#56626d", line: "#1f2529", ink: "#dfe6ec", ink2: "#93a0aa", ink3: "#5d6870", accent: "#f2932e", selection: "#e2584f", playhead: "#9be564", gridBar: "#4b565f", gridBeat: "#3c464e", rec: "#e8453c", solo: "#8ddc4a", mute: "#3a4248", input: "#e8453c", meterLo: "#4fd04f", meterMid: "#e6d23a", meterHi: "#e8453c" } },
  { id: "pattern-light", name: "Pattern Light", like: "FL Studio", mode: "light", look: { clips: "bar", velocity: "shade", density: "normal", buttons: "round" },
    p: { bg: "#c5cad0", panel: "#d3d8dd", raised: "#e3e7eb", timeline: "#d9dee3", header: "#dfe3e7", headerSel: "#b7c3ce", line: "#a4acb3", ink: "#1b2025", ink2: "#4f5a63", ink3: "#8e979f", accent: "#e07f19", selection: "#e2584f", playhead: "#3a9a2a", gridBar: "#aab3bb", gridBeat: "#bfc6cc", rec: "#e8453c", solo: "#6fbf2f", mute: "#9aa3aa", input: "#e8453c", meterLo: "#4fd04f", meterMid: "#e6d23a", meterHi: "#e8453c" } },
  { id: "modular-dark", name: "Modular Dark", like: "Bitwig Studio", mode: "dark", look: { clips: "fill", velocity: "shade", density: "compact", buttons: "square" },
    p: { bg: "#1e1e1e", panel: "#262626", raised: "#343434", timeline: "#3b3b3b", header: "#2e2e2e", headerSel: "#c8c8c8", line: "#161616", ink: "#d0d0d0", ink2: "#8f8f8f", ink3: "#5c5c5c", accent: "#ff8a1f", selection: "#5a5a5a", playhead: "#ffffff", gridBar: "#4a4a4a", gridBeat: "#404040", rec: "#e8413a", solo: "#f5c400", mute: "#ff8a1f", input: "#4ac0e8", meterLo: "#45d04a", meterMid: "#e6d03a", meterHi: "#ff3b30" } },
];

const W = "#ffffff", K = "#000000";
const inkOn = (c: string) => (contrast(c, W) >= contrast(c, "#141416") ? W : "#141416");

/** Tekst `fg` zo weinig mogelijk lichter of donkerder tot hij `min` contrast heeft op elk van `bgs`. */
function ensure(fg: string, bgs: string[], min: number, toward: string): string {
  for (let t = 0; t <= 1; t += 0.05) {
    const c = mix(fg, toward, t);
    if (bgs.every((b) => contrast(c, b) >= min)) return c;
  }
  return toward;
}

/** Een palet uit het onderzoek als onze ankers en rollen (tekst wordt zo nodig iets leesbaarder). */
function fromDaw(d: DawPalette): BuiltInTheme {
  const dark = d.mode === "dark";
  const to = dark ? W : K;
  // Een lichte tijdlijn die zo donker is dat zelfs zwart niet leest (Ableton Light): iets lichter.
  let timeline = d.p.timeline;
  while (!dark && contrast(K, timeline) < 5.5) timeline = mix(timeline, W, 0.1);
  const ink = ensure(d.p.ink, [d.p.panel, timeline, d.p.raised], 4.5, to);
  const p = { ...d.p, timeline, ink, ink2: ensure(d.p.ink2, [d.p.panel], 3, to), ink3: ensure(d.p.ink3, [d.p.panel], 1.8, to) };
  // Een lichte geselecteerde spoorkop (Pro Tools, Bitwig) met lichte tekst leest niet: dan een zweem ervan.
  const seltrk = contrast(p.ink, p.headerSel) >= 3 ? p.headerSel : mix(p.header, p.headerSel, 0.3);
  const t: Partial<Record<TokenName, string>> = dark
    ? {
        shade: mix(p.bg, K, 0.7), deep: mix(p.bg, K, 0.35), well: p.bg, timeline: p.timeline, panel: p.panel, window: p.raised,
        raised: mix(p.raised, p.ink, 0.18), bright: mix(p.raised, p.ink, 0.55), white: W,
        lineDeep: mix(p.line, K, 0.6), line: p.line, line2: mix(p.line, p.panel, 0.5), lineHi: mix(p.raised, p.ink, 0.1), lineBright: W,
        inkDeep: K, inkOn: "#1b1b1d", inkDim: mix(p.ink3, p.panel, 0.35), ink3: p.ink3, ink2: p.ink2, ink: p.ink, inkHi: mix(p.ink, W, 0.6),
        overlay: W, shadow: K,
      }
    : {
        shade: mix(p.line, K, 0.2), deep: mix(p.raised, W, 0.35), well: p.raised, timeline: p.timeline, panel: p.panel, window: p.bg,
        raised: mix(p.bg, p.line, 0.35), bright: mix(p.line, p.ink, 0.25), white: W,
        lineDeep: mix(p.line, K, 0.25), line: p.line, line2: mix(p.line, p.panel, 0.45), lineHi: mix(p.panel, W, 0.4), lineBright: W,
        inkDeep: K, inkOn: "#1b1b1d", inkDim: mix(p.ink3, p.panel, 0.3), ink3: p.ink3, ink2: p.ink2, ink: p.ink, inkHi: K,
        overlay: K, shadow: mix(p.line, K, 0.5),
      };
  Object.assign(t, {
    accHi: mix(p.accent, W, 0.12), accLo: mix(p.accent, K, 0.12), accInk: inkOn(p.accent), sel: p.accent,
    selbg: mix(p.accent, p.panel, dark ? 0.55 : 0.45), seltrk, accText: dark ? mix(p.accent, W, 0.3) : mix(p.accent, K, 0.2),
    hl: p.accent, hlInk: inkOn(p.accent),
    rec: p.rec, solo: p.solo, mute: p.mute, input: p.input, meterLo: p.meterLo, meterMid: p.meterMid, meterHi: p.meterHi,
    playhead: p.playhead, selRange: p.selection, gridBar: p.gridBar, gridBeat: p.gridBeat, header: p.header,
  });
  return { ...T(d.id, d.name, d.mode, t), like: d.like, look: { ...DEFAULT_LOOK, ...d.look } };
}

export const BUILT_IN_THEMES: BuiltInTheme[] = [
  { ...DEFAULT_THEME, look: DEFAULT_LOOK },
  { ...T("ohmydaw-light", "OhMyDAW Light", "light"), look: DEFAULT_LOOK },
  ...DAW.map(fromDaw),
];

/** De kleuren van OhMyDAW Dark als stylesheet zonder gewicht (`:where`), voor de eerste tekening. */
export const DEFAULT_THEME_CSS = themeCss(DEFAULT_THEME).replace(":root{", ":where(:root){").replace("html:not([data-accent]){", ":where(html:not([data-accent])){");

/** Voor in <head>: het bewaarde thema zetten vóór de eerste tekening (theme.ts schrijft het). */
export const THEME_SCRIPT = `try{var c=localStorage.getItem("ohmydaw-theme-css");if(c){var s=document.createElement("style");s.id="omd-theme";s.textContent=c;document.head.appendChild(s);var m=/mode:(dark|light)/.exec(c);if(m)document.documentElement.dataset.theme=m[1]}}catch(e){}`;
