// Maakt src/lib/emojiData.ts: alle emoji (tot en met Emoji 14.0, zodat ze op macOS 11 en
// Windows 10 tekenen) met hun naam en zoekwoorden, per groep. Bronnen (beide MIT, zie
// THIRD-PARTY-LICENSES.md): unicode-emoji-json 0.9.0 en emojilib 4.0.3.
//
//   npm pack unicode-emoji-json@0.9.0 emojilib@4.0.3   (uitpakken in een eigen map)
//   node scripts/emoji-data.mjs <map van unicode-emoji-json/package> <map van emojilib/package>

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [uej, lib] = process.argv.slice(2);
if (!uej || !lib) throw new Error("usage: node scripts/emoji-data.mjs <unicode-emoji-json> <emojilib>");
const data = JSON.parse(readFileSync(join(uej, "data-by-emoji.json"), "utf8"));
const order = JSON.parse(readFileSync(join(uej, "data-ordered-emoji.json"), "utf8"));
const words = JSON.parse(readFileSync(join(lib, "dist/emoji-en-US.json"), "utf8"));

const GROUPS = {
  "Smileys & Emotion": "smileys",
  "People & Body": "people",
  "Animals & Nature": "nature",
  "Food & Drink": "food",
  "Travel & Places": "travel",
  Activities: "activities",
  Objects: "objects",
  Symbols: "symbols",
  Flags: "flags",
};
const out = Object.fromEntries(Object.values(GROUPS).map((g) => [g, []]));
for (const e of order) {
  const d = data[e];
  if (!d || parseFloat(d.emoji_version) > 14) continue;
  const g = GROUPS[d.group];
  if (!g) continue;
  const name = d.slug;
  const own = new Set(name.split("_"));
  const extra = [...new Set((words[e] ?? []).filter((w) => /^[a-z0-9_+-]+$/.test(w) && w !== name && !own.has(w)))].slice(0, 6);
  // Eén regel per emoji: teken, naam (slug), zoekwoorden; spaties ertussen.
  out[g].push([e, name, ...extra].join(" "));
}
const body = Object.entries(out)
  .map(([g, list]) => `  ${g}: ${JSON.stringify(list.join("\n"))},`)
  .join("\n");
writeFileSync(
  "src/lib/emojiData.ts",
  `// Gemaakt door scripts/emoji-data.mjs; niet met de hand bewerken.\n// Bronnen: unicode-emoji-json 0.9.0 en emojilib 4.0.3 (MIT, zie THIRD-PARTY-LICENSES.md).\n// Per groep een regel per emoji: teken, naam, zoekwoorden.\n\nexport const EMOJI_GROUPS = {\n${body}\n} as const;\n`,
);
console.log(Object.entries(out).map(([g, l]) => `${g} ${l.length}`).join(", "));
