// Sneltoetsen van de studio. Elke handeling is een commando met hoogstens één
// toets. Toetsen staan in sets, zodat mensen op dezelfde computer elk hun eigen
// indeling hebben, en een set begint bij een template: makemusic zelf, of de
// gangbare toetsen van een bekende DAW. Geen browser en geen React hier, zodat
// het rekenwerk na te rekenen is (scripts/verify-theory.ts).
//
// Een toets schrijven we als "Mod+Shift+Z". Mod is Cmd op de Mac en Ctrl op
// Windows en Linux, zoals elke DAW het ook doet. De toets zelf komt uit de
// fysieke plek op het toetsenbord (KeyboardEvent.code), zodat een toets ook met
// Option op de Mac of op een ander toetsenbord dezelfde blijft.

export const COMMANDS = [
  // transport
  { id: "play", group: "transport" },
  { id: "stop", group: "transport" },
  { id: "toStart", group: "transport" },
  { id: "record", group: "transport" },
  { id: "loop", group: "transport" },
  { id: "click", group: "transport" },
  { id: "countIn", group: "transport" },
  { id: "tapTempo", group: "transport" },
  // vensters
  { id: "toggleEditMix", group: "windows" },
  { id: "showEdit", group: "windows" },
  { id: "showMix", group: "windows" },
  { id: "tuner", group: "windows" },
  { id: "triads", group: "windows" },
  { id: "preferences", group: "windows" },
  { id: "hotkeys", group: "windows" },
  { id: "mapping", group: "windows" },
  // sporen
  { id: "newMono", group: "tracks" },
  { id: "newStereo", group: "tracks" },
  { id: "renameTrack", group: "tracks" },
  { id: "armTrack", group: "tracks" },
  { id: "muteTrack", group: "tracks" },
  { id: "soloTrack", group: "tracks" },
  { id: "taller", group: "tracks" },
  { id: "shorter", group: "tracks" },
  // bewerken
  { id: "undo", group: "edit" },
  { id: "redo", group: "edit" },
  { id: "copy", group: "edit" },
  { id: "paste", group: "edit" },
  { id: "clear", group: "edit" },
  { id: "split", group: "edit" },
  { id: "gridCycle", group: "edit" },
  { id: "importAudio", group: "tracks" },
  { id: "missingAudio", group: "tracks" },
  { id: "zoomIn", group: "edit" },
  { id: "zoomOut", group: "edit" },
] as const;

export type CommandId = (typeof COMMANDS)[number]["id"];
export type CommandGroup = (typeof COMMANDS)[number]["group"];
export type Bindings = Partial<Record<CommandId, string>>;

/** Wat de fysieke toetsen heten, voor zover ze een sneltoets kunnen zijn. */
const CODE_NAMES: Record<string, string> = {
  Space: "Space", Enter: "Enter", Tab: "Tab", Backspace: "Backspace", Delete: "Delete",
  ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
  Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown", Insert: "Insert",
  Equal: "=", Minus: "-", BracketLeft: "[", BracketRight: "]", Comma: ",", Period: ".",
  Slash: "/", Semicolon: ";", Quote: "'", Backquote: "`", Backslash: "\\",
  NumpadMultiply: "Num*", NumpadDivide: "Num/", NumpadAdd: "Num+", NumpadSubtract: "Num-",
  NumpadDecimal: "Num.", NumpadEnter: "NumEnter", NumpadComma: "Num,",
};

/** De naam van een fysieke toets, of null voor een toets die geen sneltoets kan zijn. */
export function keyName(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^Numpad[0-9]$/.test(code)) return "Num" + code.slice(6);
  if (/^F([1-9]|1[0-9])$/.test(code)) return code;
  return CODE_NAMES[code] ?? null;
}

export interface KeyInput {
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/**
 * Een toetsaanslag als tekst. Null bij alleen een modifier, Escape (dat is
 * altijd annuleren) of een toets die we niet kennen.
 */
export function comboOf(e: KeyInput, mac: boolean): string | null {
  if (e.code === "Escape") return null;
  const key = keyName(e.code);
  if (!key) return null;
  const parts: string[] = [];
  if (mac ? e.metaKey : e.ctrlKey) parts.push("Mod");
  if (mac && e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  parts.push(key);
  return parts.join("+");
}

const MAC_SYMBOL: Record<string, string> = { Mod: "⌘", Ctrl: "⌃", Alt: "⌥", Shift: "⇧" };
const ARROWS: Record<string, string> = { Up: "↑", Down: "↓", Left: "←", Right: "→" };

/** Een toets om te tonen: ⇧⌘Z op de Mac, Ctrl+Shift+Z elders. */
export function formatCombo(combo: string | undefined | null, mac: boolean): string {
  if (!combo) return "";
  const parts = combo.split("+");
  // "Num+" eindigt op een plus: die hoort bij de toets, niet tussen de delen.
  if (combo.endsWith("+") && parts[parts.length - 1] === "") {
    parts.splice(parts.length - 2, 2, parts[parts.length - 2] + "+");
  }
  const key = parts.pop() ?? "";
  const shownKey = ARROWS[key] ?? key;
  if (mac) {
    const order = ["Ctrl", "Alt", "Shift", "Mod"];
    const mods = order.filter((m) => parts.includes(m)).map((m) => MAC_SYMBOL[m]);
    return mods.join("") + shownKey;
  }
  const mods = parts.map((m) => (m === "Mod" ? "Ctrl" : m));
  return [...mods, shownKey].join("+");
}

/**
 * A tot en met G zonder modifier typen een akkoord. Geef je zo'n letter aan een
 * commando (Logic en Cubase doen dat met C), dan gaat het commando voor en
 * typt die letter geen akkoord meer; de andere letters wel. Dit is dus een
 * waarschuwing, geen verbod.
 */
export function reservedFor(combo: string): "typeChord" | null {
  return /^[A-G]$/.test(combo) ? "typeChord" : null;
}

/** Welk ander commando deze toets al heeft, of null als hij vrij is. */
export function conflictOf(bindings: Bindings, combo: string, except?: CommandId): CommandId | null {
  for (const c of COMMANDS) {
    if (c.id !== except && bindings[c.id] === combo) return c.id;
  }
  return null;
}

/** Een toets geven aan een commando; wie hem al had raakt hem kwijt. */
export function assign(bindings: Bindings, cmd: CommandId, combo: string | null): Bindings {
  const next: Bindings = { ...bindings };
  if (combo) {
    const other = conflictOf(next, combo, cmd);
    if (other) delete next[other];
    next[cmd] = combo;
  } else {
    delete next[cmd];
  }
  return next;
}

/** Het commando bij een toets in deze set. */
export function commandFor(bindings: Bindings, combo: string): CommandId | null {
  return conflictOf(bindings, combo);
}

/**
 * Toetsen die de browser zelf al gebruikt en niet altijd afstaat (een nieuw
 * tabblad, de adresbalk, herladen). In de desktop-app werken ze wel.
 */
const BROWSER_KEYS = new Set(["Mod+T", "Mod+W", "Mod+N", "Mod+Shift+N", "Mod+Shift+T", "Mod+L", "Mod+R", "Mod+Q", "Mod+Tab", "F5", "Mod+Shift+W"]);
export function browserReserved(combo: string): boolean {
  return BROWSER_KEYS.has(combo);
}

// ---------------------------------------------------------------- templates

export type TemplateId = "makemusic" | "protools" | "logic" | "ableton" | "cubase" | "reaper";

/**
 * Het begin van een set. De DAW-templates volgen de standaardtoetsen van dat
 * programma voor zover het die handeling kent; wat het programma niet standaard
 * op een toets heeft, staat hier ook leeg. Waar een DAW het anders noemt (Mixer
 * in plaats van Mix, Cycle in plaats van Loop) is het dichtstbijzijnde gekozen.
 */
export const TEMPLATES: Record<TemplateId, { name: string; bindings: Bindings }> = {
  makemusic: {
    name: "makemusic",
    bindings: {
      play: "Space", toStart: "Enter", record: "R", loop: "L", click: "K", countIn: "Shift+K", tapTempo: "T",
      toggleEditMix: "Mod+=", newMono: "Mod+Shift+N", renameTrack: "Mod+Shift+R",
      armTrack: "Shift+R", muteTrack: "Shift+M", soloTrack: "Shift+S", taller: "Mod+Up", shorter: "Mod+Down",
      undo: "Mod+Z", redo: "Mod+Shift+Z", copy: "Mod+C", paste: "Mod+V", clear: "Delete",
      zoomIn: "Mod+]", zoomOut: "Mod+[", hotkeys: "Mod+/", mapping: "Mod+K",
      split: "Mod+E", gridCycle: "Mod+G", importAudio: "Mod+Shift+I",
    },
  },
  protools: {
    name: "Pro Tools",
    bindings: {
      play: "Space", toStart: "Enter", record: "F12", loop: "Mod+Shift+L", click: "Num7", countIn: "Num8",
      toggleEditMix: "Mod+=", newMono: "Mod+Shift+N",
      armTrack: "Shift+R", muteTrack: "Shift+M", soloTrack: "Shift+S", taller: "Ctrl+Up", shorter: "Ctrl+Down",
      undo: "Mod+Z", redo: "Mod+Shift+Z", copy: "Mod+C", paste: "Mod+V", clear: "Delete",
      zoomIn: "Mod+]", zoomOut: "Mod+[", mapping: "Mod+K",
      split: "Mod+E", importAudio: "Mod+Shift+I",
    },
  },
  logic: {
    name: "Logic Pro",
    bindings: {
      play: "Space", toStart: "Enter", record: "R", loop: "C", click: "K", countIn: "Shift+K",
      toggleEditMix: "X", newMono: "Mod+Alt+N",
      muteTrack: "M", soloTrack: "S", taller: "Mod+Down", shorter: "Mod+Up",
      undo: "Mod+Z", redo: "Mod+Shift+Z", copy: "Mod+C", paste: "Mod+V", clear: "Delete",
      zoomIn: "Mod+Right", zoomOut: "Mod+Left", mapping: "Mod+K",
      split: "Mod+T", importAudio: "Mod+Shift+I",
    },
  },
  ableton: {
    name: "Ableton Live",
    bindings: {
      play: "Space", toStart: "Home", record: "F9", loop: "Mod+L",
      toggleEditMix: "Tab", newMono: "Mod+T", renameTrack: "Mod+R",
      taller: "Alt+=", shorter: "Alt+-",
      undo: "Mod+Z", redo: "Mod+Shift+Z", copy: "Mod+C", paste: "Mod+V", clear: "Delete",
      zoomIn: "=", zoomOut: "-", mapping: "Mod+K",
      split: "Mod+E",
    },
  },
  cubase: {
    name: "Cubase",
    bindings: {
      play: "Space", toStart: "Num.", record: "Num*", loop: "Num/", click: "C",
      toggleEditMix: "F3", armTrack: "R", muteTrack: "M", soloTrack: "S", taller: "Mod+Down", shorter: "Mod+Up",
      undo: "Mod+Z", redo: "Mod+Shift+Z", copy: "Mod+C", paste: "Mod+V", clear: "Delete",
      zoomIn: "H", zoomOut: "G", mapping: "Mod+K",
    },
  },
  reaper: {
    name: "REAPER",
    bindings: {
      play: "Space", toStart: "Home", record: "Mod+R", loop: "R",
      toggleEditMix: "Mod+M", newMono: "Mod+T", split: "S",
      undo: "Mod+Z", redo: "Mod+Shift+Z", copy: "Mod+C", paste: "Mod+V", clear: "Delete",
      zoomIn: "=", zoomOut: "-", mapping: "Mod+K",
    },
  },
};

// ---------------------------------------------------------------- tap tempo

/** Na zo lang stilte begint tappen opnieuw. */
export const TAP_RESET_MS = 2000;

/**
 * Het tempo uit getapte momenten (in milliseconden). De laatste acht tikken
 * tellen; zat er ergens een gat van meer dan twee seconden, dan telt alleen wat
 * erna kwam. Minder dan twee tikken geeft nog geen tempo. Afgerond op hele bpm,
 * zoals het tempo van een stuk ook bewaard wordt.
 */
export function tapBpm(times: number[]): number | null {
  let start = 0;
  for (let i = 1; i < times.length; i++) if (times[i] - times[i - 1] > TAP_RESET_MS) start = i;
  const used = times.slice(Math.max(start, times.length - 8));
  if (used.length < 2) return null;
  const span = used[used.length - 1] - used[0];
  if (span <= 0) return null;
  const bpm = Math.round((60000 * (used.length - 1)) / span);
  return Math.max(30, Math.min(300, bpm));
}

/**
 * De toetsen van een template voor dit systeem. Buiten de Mac is Ctrl zelf al
 * Mod, dus een Mac-toets met Ctrl wordt daar Mod (Ctrl+Up wordt Ctrl+Up).
 */
export function templateBindings(id: TemplateId, mac: boolean): Bindings {
  const out: Bindings = {};
  for (const [cmd, combo] of Object.entries(TEMPLATES[id].bindings) as [CommandId, string][]) {
    out[cmd] = mac ? combo : combo.replace(/(^|\+)Ctrl\+/, "$1Mod+").replace(/^Mod\+Mod\+/, "Mod+");
  }
  return out;
}
