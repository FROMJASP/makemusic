# Analyzer

Stap 2 van de effectenlijst uit `docs/gaten.md` (4-12-2026). Een los venster zoals het analyzerdeel van Pro-Q of
Insight: spectrum, stereobeeld (goniometer), correlatie en breedte, van de master of van een spoor.

## Openen en bron

View > Analyzer, het macOS-menu View, of commando `analyzer` (OhMyDAW Mod+Alt+Y; TEMPLATE_REV 23). Rechtsboven kies je
de bron: Master, "Selected track" (volgt het gekozen spoor) of een spoor. De keuze staat per computer in
`ohmydaw-analyzer`; een spoor dat er niet meer is valt terug op de master.

## Waar de monsters vandaan komen

Dezelfde aftakking als het spectrum in de EQ (`docs/eq.md`, `engine/src/scope.rs`): een spoor na fader en pan, de master
na de masterketen, alleen live. `watchScope` (src/lib/scope.ts) haalt ~30 keer per seconde 8192 monsters per kanaal op;
alle kijkers (EQ-vensters en de analyzer) delen één verzoek, hooguit vier bronnen. Zonder motor (browser) blijft het
venster leeg en zegt het dat.

## Wat het tekent

Eén beeldlus (`requestAnimationFrame`) buiten React; React tekent alleen het venster en de bronkeuze. Getallen via
`textContent`, balkjes via `style.left`.

- **Spectrum**: FFT van 8192 met Hann (een sinus op volle sterkte is 0 dB), links plus rechts in vermogen, 1/12 octaaf
  gladmaking, 20 Hz tot 20 kHz, 0 tot -90 dBFS. Omhoog meteen, omlaag hooguit 24 dB per seconde (`fallTo`). De
  piekhouder blijft 1,5 s staan en zakt dan 12 dB per seconde, nooit onder wat er nu is (`holdPeaks`).
- **Goniometer**: x = (R - L) / 2, y = (L + R) / 2 (`gonioPoint`). Mono staat recht omhoog tot y = 1, alleen links
  schuin linksboven, tegengesteld plat. Het vorige beeld dooft uit (6 per seconde).
- **Correlatie**: -1 tot 1 (`correlation`), **breedte**: het deel van het vermogen in het zijsignaal (`stereoWidth`, 0
  mono, 50% los van elkaar, 100% tegengesteld). Beide met een tijdconstante van 0,3 s (`smooth`).

## Testen

- `verify-eq.ts` (in `verify:theory`): goniometer, valtijd, piekhouder, de meter (1 - 1/e na tau), correlatie en
  breedte, met de hand uitgeschreven.
- `.qa-out/site/analyzer.mjs`: nagebootste motor die links een sinus en rechts dezelfde sinus omgekeerd en zachter
  aftakt; controleert bron, verzoek aan de motor, correlatie negatief, breedte boven 50% en dat er getekend wordt.
  `DEVLOG=1` maakt `public/devlog/analyzer.jpg`.
