# Stem: luidheid, stemeffecten en de stemketen

3-12-2026, app 0.57.0. Voor voice-over en podcast (de cursisten van Stemacteren): opnames
aanleveren op een vaste luidheid, zonder technische kennis.

## Luidheidsmeter (EBU R128 / ITU-R BS.1770-4)

- `engine/src/loudness.rs`: K-weging (hoogschap plus hoogdoorlaat, voor elke samplerate
  uitgerekend met de parameters uit de norm), energie per stap van 100 ms, momentary (4 stappen),
  short-term (30 stappen), integrated met de poorten -70 LUFS en -10 LU via een histogram van
  0,05 LU (geen allocatie), true peak met 4x overbemonsteren (2x vanaf 96 kHz, 1x vanaf 192 kHz),
  venster-sinc met 16 tikken per fase.
- Master: `Player.loud`, na de masterfader. Sporen: hoogstens 4 tegelijk (`MAX_WATCH`), na fader
  en pan (`feed_watch` in `Mixdown::route` en bij parallelle sporen bij het optellen); een spoor
  dat een buffer niets gaf krijgt stilte. Elke start of sprong begint opnieuw (`restart`).
- `engine_loudness(tracks, reset)`: zet de gemeten sporen (index in het arrangement), telt een
  reset op en geeft master plus sporen. De rekenthread schrijft na elk blok (`Shared.loud`).
- Scherm: `LoudnessMeter.tsx`, een blok `loudness` in de gereedschapsbalk, standaard uit
  (`TOOL_HIDDEN`, Layout rev 3), aan in Voice-over. Tien keer per seconde, buiten React om.

## Export met een luidheidsdoel

- `src/lib/loudness.ts`: dezelfde meting exact (alle blokken bewaard), `normalizeGain`.
- `applyLoudness` in `bounce.ts` (ook `bounceViaEngine`): meten, één versterking, nooit boven
  het plafond voor true peak (dan haalt hij het doel niet en meldt "peak limit"). Alleen de mix;
  stems blijven zoals ze zijn.
- Keuzes: Podcast -16, Broadcast -23, Streaming -14, eigen waarde; plafond standaard -1 dBTP.
  Bewaard in `studio.export.loudness`. Een workspace kiezen zet het doel (`Workspace.loudness`).

## Stemeffecten

Rust in `engine/src/fx/voice.rs`, dezelfde rekensom als AudioWorklet in `src/lib/voiceFx.ts`
(mixer en export; geladen in `loadKeyComp`). Alles f64, monster voor monster, dus blokgrootte maakt
niet uit. Altijd stereo (de browser maakt van mono links en rechts gelijk; de motor ook). Ze
rekenen in stilte door (geen idle), anders loopt hun toestand uit de pas met de browser.

- **De-esser** (`freq`, `threshold`, `range`): hoogdoorlaat (RBJ) als detector, volger 0,5/60 ms,
  verhouding 4 boven de drempel, breedband (geen faseverschil tussen banden).
- **Gate** (`threshold`, `range`, `ratio`, `attack`, `release`): expander; ratio 20 is een gate.
- **Ruisonderdrukking** (`reduce`): FFT 1024, stap 256, wortel-Hann voor en na, aftrek 2x het
  profiel met een vloer van `reduce` dB, dichtgaan half zo snel als open. Latentie 1024 monsters,
  niet gecompenseerd (de export ook niet, dus gelijk). Profiel `Effect.profile` (513 getallen, vijf
  cijfers), geleerd met "Learn noise": `learnNoise` rekent het spoor uit met de inserts ervoor
  (`renderStem`) en neemt de selectie of het stilste halve seconde (`quietestPart`).

## Stemketen

`voiceChain()` in `effects.ts`: gate (expander 2,5:1), EQ (laag weg op 80 Hz), de-esser (6 kHz),
compressor (3:1, +4 dB), limiter -1 dB. In het insertmenu onder VOICE.

## Testen

- `cargo test -p ohmydaw-engine loudness voice luidheid`: Tech 3341 test 1 tot 5 en 9, momentary,
  true peak (fs/4, fs/6, fs/8), andere samplerates, meter via de speler.
- `pnpm verify:theory` draait `scripts/verify-loudness.ts`: K-weging tegen de coëfficiënten uit de
  norm, Tech 3341, normaliseren.
- `pnpm verify:parity` variant `stem`: de drie effecten mono en stereo, op de master, met een lijn en
  een geleerd profiel (-134 dB).
- `.qa-out/site/voice.mjs`: meter in de balk, stemketen, leren, herladen, export meet -16,0 LUFS,
  meter met een nagebootste motor.
