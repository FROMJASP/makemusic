// De muis van OhMyDAW: standaard die van het systeem, en onder Setup >
// Preferences > For nerds een paar eigen sets. Per computer bewaard; het
// inlinescript in de root-layout zet hem al voor de eerste tekening.

export const CURSORS = ["system", "ohmydaw", "big", "precision", "fader"] as const;
export type CursorSet = (typeof CURSORS)[number];

const KEY = "ohmydaw-cursor";

export function cursorSet(): CursorSet {
  try {
    const v = localStorage.getItem(KEY);
    return (CURSORS as readonly string[]).includes(v ?? "") ? (v as CursorSet) : "system";
  } catch {
    return "system";
  }
}

export function setCursorSet(c: CursorSet) {
  try {
    if (c === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, c);
  } catch {}
  if (c === "system") delete document.documentElement.dataset.cursor;
  else document.documentElement.dataset.cursor = c;
}

/** Voor in <head>: de keuze zetten voor de pagina getekend wordt. */
export const CURSOR_SCRIPT = `try{var c=localStorage.getItem(${JSON.stringify(KEY)});if(c&&${JSON.stringify(CURSORS.slice(1))}.indexOf(c)>=0)document.documentElement.dataset.cursor=c}catch(e){}`;
