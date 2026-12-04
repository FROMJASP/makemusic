// Comping per stuk (docs/comping.md): vegen, bijsnijden, crossfades op de naden, samensmelten, klikken. Tegen waarden
// die met de hand zijn uitgeschreven. npx tsx scripts/verify-compswipe.ts
import { clickSpan, compSwipe, litSpans } from "../src/lib/compSwipe";
import { regionTime, type Region } from "../src/lib/regions";
import type { SongData } from "../src/lib/song";

let failures = 0;
function check(name: string, ok: boolean, detail: unknown) {
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${JSON.stringify(detail)}`);
}
const near = (a: number | undefined, b: number, eps = 1e-9) => typeof a === "number" && Math.abs(a - b) <= eps;

// 120 tellen per minuut in 4/4: een maat is 2 s. Elke take is 20 s lang.
const rt = regionTime({ title: "t", bpm: 120, sections: [] } as unknown as SongData, []);
const src = () => 20;
const R = (x: Partial<Region>): Region => ({ id: "?", takeId: "A", start: 0, offset: 0, length: 0, fadeIn: 0, fadeOut: 0, ...x });
const a = R({ id: "a", takeId: "A", start: 0, offset: 0, length: 8 });

// A. Take B over maat 1,5 tot 2,25 (3 tot 4,5 s). Links: A tot 3 s, dan een crossfade van 10 ms rond 3 s: A loopt 5 ms
// door (lengte 3,005, fade uit 0,01), B begint 5 ms eerder (2,995 s = maat 1,4975, offset 2,995, fade in 0,01). Rechts
// rond 4,5 s: B tot 4,505 s (lengte 1,51), A weer vanaf 4,495 s (maat 2,2475, offset 4,495, lengte 3,505).
const A1 = compSwipe([a], R({ id: "b", takeId: "B", start: 1.5, offset: 3, length: 1.5 }), rt, src);
const [x0, x1, x2] = A1;
check("A: drie stukken", A1.length === 3, A1.map((x) => x.id));
check("A: links A, crossfade uit", x0.id === "a" && near(x0.length, 3.005) && near(x0.fadeOut, 0.01), x0);
check("A: B in het midden met twee crossfades", x1.id === "b" && near(x1.start, 1.4975) && near(x1.offset, 2.995) && near(x1.length, 1.51) && near(x1.fadeIn, 0.01) && near(x1.fadeOut, 0.01), x1);
check("A: rechts weer A", x2.takeId === "A" && near(x2.start, 2.2475) && near(x2.offset, 4.495) && near(x2.length, 3.505) && near(x2.fadeIn, 0.01) && near(x2.fadeOut, 0), x2);
check("A: crossfades met dezelfde vorm aan beide kanten", JSON.stringify(x0.fadeOutShape) === JSON.stringify(x1.fadeInShape) && JSON.stringify(x1.fadeOutShape) === JSON.stringify(x2.fadeInShape) && !!x0.fadeOutShape, [x0.fadeOutShape, x1.fadeInShape]);

// B. Hetzelfde stuk weer uit A: alles valt terug in één region, precies de oude.
const B1 = compSwipe(A1, R({ id: "c", takeId: "A", start: 1.5, offset: 3, length: 1.5 }), rt, src);
check("B: één region, de oude", B1.length === 1 && B1[0].id === "a" && near(B1[0].start, 0) && near(B1[0].offset, 0) && near(B1[0].length, 8) && B1[0].fadeIn === 0 && B1[0].fadeOut === 0 && !B1[0].fadeOutShape, B1);

// B2. Na A nog B over maat 2 tot 3 (offset 4): sluit aan op het B-stuk, dus één B van maat 1,5 tot 3 (offset 3, 3 s),
// met de crossfades rond 3 s en 6 s. A rechts begint op 5,995 s (maat 2,9975, offset 5,995, lengte 2,005).
const H1 = compSwipe(A1, R({ id: "k", takeId: "B", start: 2, offset: 4, length: 2 }), rt, src);
check("B2: drie stukken", H1.length === 3, H1.map((x) => x.id));
check("B2: B samengesmolten", H1[1].id === "b" && near(H1[1].start, 1.4975) && near(H1[1].offset, 2.995) && near(H1[1].length, 3.01) && near(H1[1].fadeIn, 0.01) && near(H1[1].fadeOut, 0.01), H1[1]);
check("B2: A rechts", near(H1[2].start, 2.9975) && near(H1[2].offset, 5.995) && near(H1[2].length, 2.005), H1[2]);

// C. Een lege comp: één region, geen fades.
const C1 = compSwipe([], R({ id: "d", takeId: "B", start: 1, offset: 2, length: 2 }), rt, src);
check("C: los, zonder fades", C1.length === 1 && C1[0].fadeIn === 0 && C1[0].fadeOut === 0, C1);

// D. Een gat ertussen (B van 3 tot 4 naast A tot maat 2): geen crossfade.
const D1 = compSwipe([R({ id: "e", takeId: "A", start: 0, offset: 0, length: 4 })], R({ id: "f", takeId: "B", start: 3, offset: 6, length: 2 }), rt, src);
check("D: gat, geen crossfade", D1.length === 2 && D1.every((x) => x.fadeIn === 0 && x.fadeOut === 0), D1);

// E. Aan het begin van het bestand (offset 0) kan B niet eerder beginnen: A loopt de hele 10 ms door.
const E1 = compSwipe([R({ id: "g", takeId: "A", start: 0, offset: 0, length: 8 })], R({ id: "h", takeId: "B", start: 2, offset: 0, length: 4 }), rt, src);
check("E: A loopt 10 ms door, B begint op de naad", near(E1[0].length, 4.01) && near(E1[0].fadeOut, 0.01) && near(E1[1].start, 2) && near(E1[1].fadeIn, 0.01), [E1[0].length, E1[1].start]);

// F. Klikken: op een region van de comp dat stuk (B loopt 5 ms door tot 2,2525), anders de maat.
check("F: klik op B", near(clickSpan(A1, 2, rt)[0], 1.4975) && near(clickSpan(A1, 2, rt)[1], 2.2525), clickSpan(A1, 2, rt));
check("F: klik op de rechter A", near(clickSpan(A1, 3, rt)[0], 2.2475) && near(clickSpan(A1, 3, rt)[1], 4), clickSpan(A1, 3, rt));
check("F: klik zonder comp", JSON.stringify(clickSpan([], 2.7, rt)) === JSON.stringify([2, 3]), clickSpan([], 2.7, rt));

// G. Wat oplicht op de baan van B.
const lit = litSpans(A1, "B", rt);
check("G: B licht op van 1,4975 tot 2,2525", lit.length === 1 && near(lit[0][0], 1.4975) && near(lit[0][1], 2.2525), lit);

console.log(failures ? `${failures} FOUT` : "Comping per stuk: alle controles kloppen.");
process.exit(failures ? 1 : 0);
