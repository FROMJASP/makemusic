// Meer sporen of clips in één keer hernoemen: één naam met een oplopend nummer
// ("Vox 1", "Vox 2", ...) of zoeken en vervangen in de namen. Geen React hier: in
// verify:theory.

export type RenameRule =
  | { kind: "number"; base: string; start: number }
  | { kind: "replace"; find: string; with: string; matchCase: boolean };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * De nieuwe namen, in dezelfde volgorde. Een naam die leeg zou worden blijft zoals hij
 * was; alles wordt ingekort tot `max` tekens.
 */
export function renameAll(names: readonly string[], rule: RenameRule, max = 40): string[] {
  return names.map((old, i) => {
    let next = old;
    if (rule.kind === "number") {
      const base = rule.base.trim();
      const n = Math.max(0, Math.floor(Number.isFinite(rule.start) ? rule.start : 1)) + i;
      next = base ? `${base} ${n}` : String(n);
    } else if (rule.find) {
      next = old.replace(new RegExp(escape(rule.find), rule.matchCase ? "g" : "gi"), () => rule.with);
    }
    next = next.replace(/\s+/g, " ").trim().slice(0, max).trim();
    return next || old;
  });
}

/** Het gemeenschappelijke begin van de namen, als voorstel ("Vox" uit "Vox L" en "Vox R"). */
export function commonBase(names: readonly string[]): string {
  if (!names.length) return "";
  let p = names[0];
  for (const n of names) while (!n.startsWith(p)) p = p.slice(0, -1);
  // Niet midden in een woord eindigen ("G" uit "Guitar" en "Gtr"), en geen nummer of streepje erachter.
  p = p.replace(/\d+$/, "");
  const ends = /[\s_\-.]$/.test(p) || names.every((n) => n.length === p.length || /[\s_\-.\d]/.test(n[p.length]));
  if (!ends) p = p.replace(/\S*$/, "");
  return p.replace(/[\s_\-.\d]+$/, "").trim();
}
