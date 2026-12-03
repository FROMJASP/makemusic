# Time-stretch en transponeren (elastische regions)

3-12-2026, app 0.59.0. Zoals Elastic Audio in Pro Tools, Flex in Logic en Warp in Ableton.

## Wat het doet

- **Follow tempo** (regionmenu, blok ELASTIC): de region krijgt een eigen tempo (`Region.elastic.bpm`,
  tellen per minuut in het bestand) en ligt vanaf dan in tellen op de tijdlijn. Verander je het tempo of de
  tempokaart (ook ramps), dan wordt hij langer of korter en blijft de toon. Aanzetten verschuift niets: hij
  krijgt het tempo waarop hij nu klinkt (`setElastic`). Uitzetten speelt hem weer op eigen snelheid vanaf
  hetzelfde begin. Werkt op alle gekozen regions tegelijk, in een undo-stap.
- **Conform to take tempo**: op het tempo van de opname (`Take.bpm`) zetten, als hij nu anders klinkt.
- **Uitrekken (TCE)**: Cmd (Mac) of Ctrl op een rand en slepen. De rand licht op in de highlight-kleur
  (`withStretch`, zone `stretchStart`/`stretchEnd`), de region wordt elastisch met een ander tempo
  (`stretchTo`), begrensd op een kwart tot vier keer zijn eigen snelheid. Van links blijft het eind staan.
- **Transponeren**: rij met -12, -7, -5, -1, +1, +5, +7, +12 (telt op bij wat er staat) en **Transpose...**
  voor een eigen waarde: `3`, `-1.5`, `25c` of `-2 st 25 ct` (`parseSemitones`). Op een cent, hoogstens twee
  octaven (`setPitch`). Kan ook zonder Follow tempo. De naam van de region toont `↔` en de transpositie.
- **Algorithm** (alleen elastisch): Polyphonic (standaard, alles) of Rhythmic (drums: knippen op de
  aanslagen, `elastic.mode: "rhythmic"`).
- **Tape-stand** (varispeed) blijft apart: een elastische region volgt zijn eigen tempo, ook met tape aan.

## Hoe

**Scherm** (`src/lib/regions.ts`, in `verify:theory`): `fileSec` en `barAfterFile` rekenen voor een elastische
region in tellen (`quartersBetween`, `barOfQ`), dus knippen, bijsnijden, crossfades en het tekenen volgen
vanzelf. `elasticWarp(rt, r)` maakt de punten voor de motor: (seconde op de tijdlijn vanaf het begin, seconde in
het bestand), twee punten zonder wisselingen, een punt op elke tempowissel en per zestiende in een ramp.
`nativeSpec` stuurt dan `elastic: { warp, pitch?, mode? }` in plaats van `rate`. De browser speelt een
elastische region als tape (goede plek, niet de goede toon); de browserstudio krijgt geen nieuwe geluidsfuncties.

**Motor** (`engine/src/stretch.rs`): een elastische region wordt vooraf uitgerekend, buiten de audiothread, en
daarna als gewone monsters gespeeld (`RegionPlan` met de uitgerekende take, offset 0). Daarom klinken afspelen,
export (`BounceJob`), freeze en bounce in place tot op het bitje hetzelfde.
- `Job::of(region)`: de warp in monsters, de lengte, halve tonen, ritmisch. Een warp van een seconde per seconde
  zonder toon speelt gewoon (geen werk).
- `prepare(spec)` rekent alle nieuwe regions tegelijk over de kernen uit (`set_arrangement` doet dat zonder de
  sloten vast te houden; `BounceJob` ook). Al bekende regions gaan zonder thread.
- Cache: per sleutel (take, lengte, kanalen, samplerate, warp, toon, stand, `VERSION`) een `Weak`, dus zolang een
  arrangement hem gebruikt. Langer dan 5 s (`DISK_SECONDS`) gaat hij als float-wav naar de cachemap van de app
  (`set_cache_dir`, `<app cache>/stretch`, 14 dagen bewaard) en speelt hij van schijf zoals een take (disk.rs,
  alleen de komende seconden in het geheugen). Na een herstart hoeft niets opnieuw.
- Fades staan in seconden van het bestand; de motor rekent ze via de warp om naar de tijdlijn.

**Algoritme** (crate `stretch/`, `ohmydaw-stretch`): Signalsmith Stretch 1.3.1 (MIT, Geraint Luff /
Signalsmith Audio), header-only C++ in `stretch/vendor/`, met een eigen kleine C-schil (`src/wrapper.cpp`,
`cc`, geen bindgen). Een phase vocoder die per band de fase van de dichtstbijzijnde piek volgt (phase
locking) met eigen behandeling van transiënten. Vaste seed: bij meer dan 2x vertragen gebruikt hij toeval in de
fase, en motor en export moeten gelijk zijn.
- `render(warp, len, read)`: in stukjes van 256 monsters uitvoer, met precies zoveel invoer als de warp zegt
  (een tempoverloop volgt hij dus fijn). De vertraging is nagemeten met een klap (`een_klap_valt_...`): uitvoer
  `j` klinkt als invoer `F(j - 2 * outputLatency)`, dus we voeren met `outputLatency` voorsprong en gooien de
  eerste `2 * outputLatency` weg. Invoer voor en na het stuk komt mee (geen inzwaaien aan de randen).
- **Transponeren** doet Signalsmith zelf ook, maar dat zat bij lage tonen tot 11 cent ernaast (220 Hz +1: 9,7
  cent, -3: 10,8 cent; gemeten met een DFT-piek). Daarom: stretchen met `m = 2^(halve tonen / 12)` en dan
  resamplen met `m` (de sinc van de tape-stand, `varispeed::Kernel`). Gemeten binnen 1 cent
  (`transponeren_is_op_de_cent`).
- **Ritmisch** (`render_slices`): `onsets` zoekt aanslagen (energie van het verschil tussen monsters, 6x boven
  het gemiddelde van de 8 hops ervoor, minstens 50 ms uit elkaar, 1 ms voor de aanslag), elk stuk begint op
  `warp.inv(aanslag)` en speelt op eigen snelheid; langzamer is daarna even stil, sneller wordt afgekapt, met
  fades van 4 ms (uit) en 0,5 ms (in). De klap is het origineel, monster voor monster.

## Kwaliteit (gemeten)

Een noisy klap elke halve seconde, energie in de 30 ms voor de klap tegen de 10 ms erna:

| verhouding | Polyphonic (120 ms venster) | Rhythmic |
|---|---|---|
| 0,8 | -27,8 dB | stil (< -60 dB) |
| 1,25 | -28,6 dB | stil |
| 2 | -15,6 dB | stil |

Een kleiner venster hielp nauwelijks (60 ms: -30 dB, 25 ms: -32 dB) en kost toon in de lage tonen, dus de
standaard blijft 120 ms en drums krijgen Rhythmic. Toonhoogte van stretchen alleen: 0,0 cent op 220 tot
1000 Hz bij 0,5 tot 1,25 keer.

## Rekenlast (de Mini, 12 kernen)

`cargo run --release -p ohmydaw-engine --example stretch [-- <sporen> <seconden>]`:
- 1 minuut stereo stretchen: 0,37 s (180 x realtime); met transponeren 0,88 s (76 x); ritmisch 0,02 s.
- 32 sporen van 30 s elastisch, allemaal tegelijk (een tempowijziging): 1,1 s wachten, 343 MB als ze in het
  geheugen zouden staan (in de app: schijf).
- Afspelen daarna, buffer 128: 1,4% van de beschikbare tijd, gelijk aan gewone regions.
- `ELASTIC=1` bij `orchestra` (150 sporen, 48 verschillende regions in 0,66 s) en `plugin_load`: afspelen
  kost hetzelfde als zonder.

## Testen

- `cargo test -p ohmydaw-stretch`: toon blijft bij langer en korter, plek van een klap, aanslagen vinden,
  ritmisch zonder voor-echo, steeds dezelfde uitvoer. Ook in CI op Windows (MSVC).
- `cargo test -p ohmydaw-engine stretch::`: op de cent transponeren, langer en hoger tegelijk, cache, schijf.
- `pnpm verify:theory`: `setElastic`, `stretchTo`, `setPitch`, `elasticWarp` over een tempowissel, knippen.
- `pnpm verify:parity` variant `stretch`: elastisch over een sprong en een ramp, getransponeerd (+3,25), ritmisch
  en alleen transponeren (-5). Afspelen door de rekenthread met takes en uitgerekend geluid van schijf
  (`DISK=1`, `OHMYDAW_STRETCH_DIR`) tegen de export van de motor (`BOUNCE=1`): bit voor bit gelijk.
- Headless: `.qa-out/site/stretch.mjs` (menu, tempo wijzigen, Transpose, TCE, undo, herladen, wat de motor krijgt).

## Nog niet

- Warp markers met de hand zetten en slepen. Kwantiseren zet ze al (docs/quantize.md).
- Een elastisch spoor (nieuwe opnames vanzelf elastisch).
- Formanten behouden bij transponeren (Signalsmith kan het, niet aangezet).
- Uitrekenen terwijl je speelt is blokkerend voor dat commando (de oude stand speelt door); bij heel veel lange
  regions een voortgangsmelding.
