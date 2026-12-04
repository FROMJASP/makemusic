# Chorus, flanger en phaser

Stap 3 van de effectenlijst uit `docs/gaten.md` (4-12-2026). Drie modulatie-effecten in de inserts, ook als effect per
region. Zelf geschreven: de rekensom staat in `src/lib/modFx.ts` (AudioWorklet voor de mixer en de export) en regel voor
regel in `engine/src/fx/modfx.rs` (de motor), in f64 en monster voor monster.

## Parameters

| Effect | Parameters (standaard) |
|---|---|
| Chorus | `rate` 0,05 tot 5 Hz (0,8), `depth` 0 tot 10 ms (3), `delay` 5 tot 30 ms (15), `mix` % (50) |
| Flanger | `rate` (0,25), `depth` 0 tot 5 ms (2), `delay` 0,1 tot 10 ms (1), `feedback` -95 tot 95 % (50), `mix` (50) |
| Phaser | `rate` (0,4), `depth` 0 tot 100 % (70), `freq` 100 tot 4000 Hz (800), `feedback` 0 tot 90 % (40), `stages` 2 tot 8 (4), `mix` (50) |

Alles is te automatiseren behalve `stages`.

## Hoe het rekent

- **LFO**: een sinus, fase van 0 tot 1, per monster `rate / sr` verder. Rechts loopt een kwart periode voor, dus ook een
  mono spoor wordt breed (altijd stereo, zoals de stemeffecten).
- **Chorus en flanger** (`ModDelay`): een ringbuffer van 60 ms per kanaal. Vertraging `delay + depth * (0,5 + 0,5 sin)`
  ms, minstens een monster, lineair tussen twee monsters gelezen. Eerst lezen, dan schrijven: in de buffer gaat de
  ingang plus `feedback` maal het natte (chorus 0, flanger tot 95%). Uit: droog maal (1 - mix) plus nat maal mix.
- **Phaser** (`ModPhaser`): 2 tot 8 allpass-trappen van de eerste orde (bilineair, a = (t - 1) / (t + 1) met
  t = tan(pi f / sr)). De frequentie zwaait tot twee octaven rond `freq` (`freq * 2^(2 depth sin / 100)`), begrensd op 20 Hz
  en 0,45 sr. Terugkoppeling van de laatste trap naar de ingang. Twee trappen op hun eigen frequentie draaien samen 180
  graden: met mix 50 een notch.
- **Motor**: `Voice::Delay` en `Voice::Phaser` in `engine/src/fx/mod.rs`, net als de stemeffecten altijd doorrekenend
  (ook in stilte), zodat de LFO gelijk loopt met die van de browser. Geen allocatie na `new`.
- **Browser en export**: worklets `omd-chorus`, `omd-flanger`, `omd-phaser`, geladen met de stemeffecten
  (`VOICE_SOURCE` in voiceFx.ts); zonder worklet gaat het geluid erlangs. Geen nieuwe lijst per monster.

## Testen

- `verify:theory` draait `scripts/verify-modfx.ts`: met de hand (een impuls op 10 monsters, half op 2 en 3 bij 2,5, links
  6 en rechts 7 ms op fase 0, na een kwart periode andersom, terugkoppeling 1, 0,5, 0,25 en begrensd op 0,95, phaser laat
  gelijkstroom door, notch op zijn frequentie, de formule (1 - r^2) / (1 + r^2) ernaast, de zwaai van twee octaven, op
  12 kHz bij 48 kHz is elke trap precies een monster).
- `cargo test -p ohmydaw-engine fx::modfx` (dezelfde gevallen).
- `verify:parity` variant `modfx` (chorus met een lijn op de diepte, flanger met negatieve terugkoppeling op een mono
  spoor, phaser met zes trappen op de master met een lijn op de frequentie): -108 dB.
- `.qa-out/site/modfx.mjs` (insertmenu, standaardwaarden, venster, schuif, de motor krijgt ze; `DEVLOG=1` maakt
  `public/devlog/modfx.jpg`).
