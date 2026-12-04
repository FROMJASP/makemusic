// Dynamiek en articulaties in de notatie (stap 7 van docs/notatie.md). Geen React; ScoreEditor.tsx tekent het, de
// controles staan met de hand uitgeschreven in scripts/verify-dynamics.ts.
//
// Dynamiek komt uit de aanslag: elke aanslag valt in een band (pp tot ff, de waarden van Guitar Pro en Sibelius).
// Een teken staat bij de eerste noot en waar het niveau wisselt en minstens twee aanslagen blijft (anders zou elk
// toevallig harder gespeeld nootje een teken krijgen). Een rij van drie of meer aanslagen die steeds harder of zachter
// worden (elke stap minstens 3, samen minstens 12) wordt een crescendo of decrescendo, met het nieuwe niveau aan het
// eind. Alles even hard (zoals ingetikt) geeft geen tekens. Omgekeerd zet een gekozen teken de aanslag (`DYN_VEL`).
//
// Articulaties komen uit de expression map van het spoor: de naam van de articulatie zegt welk teken (staccato,
// accent, tenuto, marcato, staccatissimo, tremolo) of welke tekst (pizz. en arco bij het wisselen).

export type Dyn = "pp" | "p" | "mp" | "mf" | "f" | "ff";
export const DYNS: Dyn[] = ["pp", "p", "mp", "mf", "f", "ff"];
/** De aanslag van een teken. */
export const DYN_VEL: Record<Dyn, number> = { pp: 33, p: 49, mp: 64, mf: 80, f: 96, ff: 112 };

/** Het niveau van een aanslag: de band rond elke waarde van `DYN_VEL`. */
export function dynOf(vel: number): Dyn {
  if (vel < 41) return "pp";
  if (vel < 57) return "p";
  if (vel < 72) return "mp";
  if (vel < 88) return "mf";
  if (vel < 104) return "f";
  return "ff";
}

export interface DynOnset {
  /** Plek in kwartnoten. */
  q: number;
  /** De aanslag (bij een akkoord de hardste). */
  vel: number;
}

export interface Hairpin {
  from: number;
  to: number;
  kind: "cresc" | "dim";
}

export interface DynMarks {
  marks: { q: number; dyn: Dyn }[];
  hairpins: Hairpin[];
}

const STEP = 3;
const SPAN = 12;

/** De tekens van een reeks aanslagen (op volgorde van tijd). */
export function dynamicsOf(onsets: DynOnset[]): DynMarks {
  const out: DynMarks = { marks: [], hairpins: [] };
  if (!onsets.length || onsets.every((o) => o.vel === onsets[0].vel)) return out;
  // Crescendo en decrescendo: de langste rijen die steeds harder of zachter worden.
  const pins: { i: number; j: number; kind: Hairpin["kind"] }[] = [];
  let i = 0;
  while (i < onsets.length - 1) {
    const up = onsets[i + 1].vel - onsets[i].vel >= STEP;
    const down = onsets[i].vel - onsets[i + 1].vel >= STEP;
    if (!up && !down) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j + 1 < onsets.length && (up ? onsets[j + 1].vel - onsets[j].vel >= STEP : onsets[j].vel - onsets[j + 1].vel >= STEP)) j++;
    if (j - i >= 2 && Math.abs(onsets[j].vel - onsets[i].vel) >= SPAN) {
      pins.push({ i, j, kind: up ? "cresc" : "dim" });
      i = j;
    } else i++;
  }
  let cur: Dyn | null = null;
  const mark = (k: number, d: Dyn) => {
    if (d === cur) return;
    out.marks.push({ q: onsets[k].q, dyn: d });
    cur = d;
  };
  for (let k = 0; k < onsets.length; k++) {
    const pin = pins.find((p) => k >= p.i && k <= p.j);
    const lvl = dynOf(onsets[k].vel);
    if (pin) {
      if (k === pin.i) {
        if (cur === null) mark(k, lvl);
        out.hairpins.push({ from: onsets[pin.i].q, to: onsets[pin.j].q, kind: pin.kind });
      } else if (k === pin.j) mark(k, lvl);
      continue;
    }
    if (cur === null) mark(k, lvl);
    else if (lvl !== cur && (k === onsets.length - 1 || dynOf(onsets[k + 1].vel) === lvl)) mark(k, lvl);
  }
  return out;
}

export type ArtMark = "staccato" | "staccatissimo" | "accent" | "marcato" | "tenuto" | "tremolo" | "pizz";

/** Welk teken bij de naam van een articulatie hoort (Engels en Nederlands); null als het geen teken heeft. */
export function artMark(name: string): ArtMark | null {
  const n = name.toLowerCase();
  if (/staccatis/.test(n)) return "staccatissimo";
  if (/pizz/.test(n)) return "pizz";
  if (/stac|spic|short|kort/.test(n)) return "staccato";
  if (/marcato/.test(n)) return "marcato";
  if (/accent/.test(n)) return "accent";
  if (/tenuto/.test(n)) return "tenuto";
  if (/trem/.test(n)) return "tremolo";
  return null;
}

/** Tekst boven de balk bij wisselen: pizz. als het begint, arco als het ophoudt. */
export function artTexts(onsets: { q: number; mark: ArtMark | null }[]): { q: number; text: string }[] {
  const out: { q: number; text: string }[] = [];
  let pizz = false;
  for (const o of onsets) {
    const now = o.mark === "pizz";
    if (now && !pizz) out.push({ q: o.q, text: "pizz." });
    if (!now && pizz) out.push({ q: o.q, text: "arco" });
    pizz = now;
  }
  return out;
}
