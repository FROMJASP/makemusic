# Saturatie en distortie

Stap 4 van de effectenlijst uit `docs/gaten.md` (4-12-2026). Effect `saturate` (Saturation) in de inserts, ook als effect
per region. Zelf geschreven: de rekensom staat in `src/lib/satFx.ts` (AudioWorklet) en regel voor regel in
`engine/src/fx/satfx.rs` (de motor), in f64.

## Parameters

| Sleutel | Wat | Standaard |
|---|---|---|
| `mode` | 0 Tape (tanh), 1 Tube (tanh(v + 0,25) - tanh(0,25), asymmetrisch), 2 Hard clip | 0 (geen automation) |
| `drive` | 0 tot 36 dB voor de vorm | 12 |
| `tone` | 1 tot 20 kHz, een pool laagdoorlaat erna; 20 kHz is uit | 20000 |
| `output` | -24 tot 12 dB | 0 |
| `mix` | droog tegen nat | 100 |

## Hoe het rekent

1. **Omhoog naar 4x**: een laagdoorlaat met een Kaiser-venster (193 tikken, beta 8, kantelpunt 0,1175 van de hoge
   samplerate, I0 als reeks van 40 termen). In vier takken (polyfase) die elk op som 1 staan, zodat een constante precies
   die constante blijft.
2. **De vorm** op elk van de vier monsters, na de drive.
3. **Terug** met dezelfde kern op som 1, het monster op 4n. Bij 48 kHz: doorlaat tot ongeveer 20 kHz, sperband vanaf
   ongeveer 25 kHz. Samen precies 48 monsters vertraging (twee keer 96 hoge monsters); niet gecompenseerd in PDC, net als
   de ruisonderdrukking, maar het droge signaal van `mix` wacht even lang, dus geen kamfilter.
4. **Buis**: de asymmetrie maakt gelijkstroom, dus een hoogdoorlaat van 10 Hz (y = x - x1 + r y1, r = 1 - 2 pi 10 / sr).
5. **Tone** (a = e^(-2 pi tone / sr)), dan de uitgang en de mix.

Motor: `Voice::Sat` in `engine/src/fx/mod.rs`, altijd doorrekenend zoals de stemeffecten, vaste buffers (geen allocatie na
`new`). Browser en export: worklet `omd-saturate`, geladen met de stemeffecten (`VOICE_SOURCE`).

## Testen

- `verify:theory` draait `scripts/verify-satfx.ts`: met de hand (tanh(0,5) = 0,46211715726, de helft bij -6,02 dB, harde
  clip op 1 en eronder onveranderd, mix 0 legt de impuls op 48, nat ook op 48 met som 1, tape en harde clip oneven, buis
  asymmetrisch en zonder gelijkstroom, tone volgens (1 - a) / wortel(1 - 2a cos w + a^2), 18 kHz hooguit 0,1 dB zachter,
  en de teruggevallen derde harmonische van 15 kHz op 3 kHz onder -70 dB; gemeten -79 dB).
- `cargo test -p ohmydaw-engine fx::satfx`.
- `verify:parity` variant `sat` (tape met een lijn op de drive, buis met tone en mix op een mono spoor, harde clip op de
  master): -136,7 dB.
- `.qa-out/site/saturate.mjs` (`DEVLOG=1` maakt `public/devlog/saturate.jpg`).
