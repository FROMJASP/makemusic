# Toonhoogtecorrectie

Stand: 4-12-2026. Coördinator (namens Jasper): "Toonhoogtecorrectie voor zang. Eerst de basis: een correctie-effect op
een spoor of region, met toonsoort, snelheid en sterkte, zoals Auto-Tune of Logic Pitch Correction. Later grafisch per
noot."

## Hoe anderen het doen

| | Hoe | Bediening |
|---|---|---|
| **Logic Pitch Correction** | insert-effect, realtime | toonsoort en toonladder (of de toonsoort van het project), Response (snelheid), Detune, Bypass per toon, "Exclude" voor tonen die niet mogen |
| **Auto-Tune (Access, Pro)** | insert-effect | Key, Scale, Retune Speed (0 is het robot-effect), Humanize (lange noten zachter corrigeren), Flex-Tune (alleen corrigeren dicht bij de toon), Formant; Graph Mode voor met de hand |
| **Melodyne** | ARA, offline | analyse naar noot-blobs, per noot toonhoogte, drift en vibrato met de hand |
| **Cubase VariAudio** | in de sample-editor | segmenten per noot, quantize pitch en straighten pitch per segment |
| **Studio One** | Melodyne via ARA | |

## Wat wij bouwen (stap 1, deze versie)

Een eigen effect **Tune** in de inserts (spoor, groep, master) en in REGION FX (effecten op één region,
`docs/regions-ux.md` 9e), met:

- **Key** (de grondtoon, C tot B) en **Scale**: chromatisch (alle twaalf tonen), majeur of mineur. Chromatisch is de
  standaard, dan werkt hij zonder iets in te stellen.
- **Speed** in ms (0 tot 400, standaard 20): hoe snel de toon naar de goede toon gaat. 0 is het hoorbare effect zoals in
  pop, 50 tot 100 klinkt natuurlijk.
- **Amount** in procent: hoeveel van de afstand tot de goede toon gecorrigeerd wordt.

Hoe het rekent, in de motor (`engine/src/fx/tune.rs`) en precies zo in de browser (`src/lib/tuneFx.ts`, een AudioWorklet
naast de stemeffecten), in f64 monster voor monster, zodat `verify:parity` motor en export gelijk houdt:

1. **Toonhoogte vinden** met YIN (de Cheveigné en Kawahara 2002) op de som van links en rechts: elke 256 monsters een
   venster van 512 monsters, tau van 1 ms tot 1/70 s (70 tot 1000 Hz, zang), drempel 0,15 en parabolisch tussen de
   monsters. Alleen optellen en vermenigvuldigen, zodat de motor en de browser dezelfde beslissingen nemen. Te zacht of
   geen duidelijke toon: niet corrigeren.
2. **Doel**: de dichtstbijzijnde toon van de toonladder; de verhouding `2^((doel - gevonden) / 12 * amount)`, gladgemaakt
   met de snelheid (eerste orde, per stap van 256 monsters).
3. **Verschuiven** met twee leeskoppen in een vertraaglijn die elkaar afwisselen met een Hann-venster (samen altijd 1),
   zoals een draaiende bandkop. De lengte van het venster is twee perioden van de gevonden toon (pitch-synchroon), en
   verandert alleen als een kop stil is (zijn gain nul), zodat het niet klikt. De twee koppen liggen dan een periode uit
   elkaar, dus bij een stem tellen ze op zonder kamfilter.

Vertraging: gemiddeld een periode (2 tot 14 ms), niet gecompenseerd, net als de ruisonderdrukking.

## Gebouwd (0.143.0)

Zoals hierboven: `engine/src/fx/tune.rs` (`Kind::Tune`, een stemeffect in `Voice`, rekent ook in stilte door zodat de
toestand gelijk blijft aan de browser), `src/lib/tuneFx.ts` (worklet `omd-tune`, geladen met de stemeffecten in
`VOICE_SOURCE`), effectsoort `tune` in `EFFECTS` met de eenheden `key` en `scale` (FxWindow toont C tot B en Chromatic,
Major, Minor). In het insertmenu onder VOICE, in de browser bij de stemeffecten en in REGION FX. Gemeten: `verify:parity`
variant `tune` -112 dB (motor tegen export), de motortests en `verify-tune.ts` corrigeren 30 cent te hoog naar binnen
5 cent, half corrigeren geeft de helft. Niet gemeten met een echte stem.

## Later

- **Grafisch per noot** (stap 2): de gevonden toonhoogte als lijn in een eigen editor over de region, noten als blokken
  (zoals Melodyne en VariAudio), per noot verschuiven en rechttrekken. Dat wordt offline (zoals REGION FX en freeze): de
  motor rekent de region, met een eigen bestand met de lijn.
- Humanize (lange noten minder), Flex-Tune (alleen dicht bij de toon), formant behouden, de toonsoort van het project
  volgen (per deel), MIDI als doel (een spoor met noten zegt welke toon).
