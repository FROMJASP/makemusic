// De muis van OhMyDAW: standaard die van het systeem, en onder Setup >
// Preferences > For nerds een paar eigen sets. Per computer bewaard; het
// inlinescript in de root-layout zet hem al voor de eerste tekening.

export const CURSORS = ["system", "ohmydaw"] as const;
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

/**
 * De keuze staat voorlopig niet in Preferences (Jasper, 1-12-2026: "haal voor
 * nerds met andere muis ook maar ff weg voor nu"). Dan geldt voor iedereen de
 * muis van het systeem; een eerder bewaarde keuze blijft staan voor als hij terugkomt.
 */
export const CURSOR_PICKER = false;

/** Voor in <head>: de keuze zetten voor de pagina getekend wordt. */
export const CURSOR_SCRIPT = !CURSOR_PICKER ? "" : `try{var c=localStorage.getItem(${JSON.stringify(KEY)});if(c&&${JSON.stringify(CURSORS.slice(1))}.indexOf(c)>=0)document.documentElement.dataset.cursor=c}catch(e){}`;
