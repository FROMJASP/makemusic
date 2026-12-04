# Sampler, drum-pads met samples, audio naar MIDI

Stand: 4-12-2026. Coördinator (namens Jasper): "Eigen instrumenten, die een volledige DAW nodig heeft. 1. Sampler zoals
Simpler of Logic Quick Sampler (one-shot, classic, slice). 2. Drum-pads met samples naast de gerekende kit. 3. Audio
naar MIDI (melodie, drums, akkoorden)."

## Hoe anderen het doen

| | Hoe |
|---|---|
| **Ableton Simpler** | Een sample op een spoor slepen maakt een Simpler. Classic (toonhoogte over het toetsenbord, loop, ADSR, filter), One-Shot (speelt het hele stuk, noot-uit doet niets), Slice (op transiënten, maten of handmatig; elk stukje een noot vanaf C1). |
| **Logic Quick Sampler** | Hetzelfde idee: Classic, One Shot, Slice, Recorder; sample op een leeg spoor slepen vraagt "Quick Sampler (Original)" of "(Optimized)". |
| **FL Studio** | Een sample in de Channel Rack is meteen een sampler-kanaal; slicen via Slicex. |
| **Drum Rack / Drum Machine Designer / FPC** | Per pad een sample, met toonhoogte, decay, volume, pan en choke (een open hi-hat wordt afgekapt door de gesloten). |
| **Audio naar MIDI** | Ableton (Melody, Harmony, Drums to MIDI), Logic (Flex Pitch "Create MIDI track"), Melodyne. |

## 1. Sampler

### In het project

`Instrument` krijgt een vierde soort: `{ type: "sampler", take, mode, root, start, end, loop, adsr, filter, gain, slices }`
(`src/lib/sampler.ts`, met `cleanSampler` voor oude of rommelige waarden):

- `take`: de take met het geluid (een geïmporteerd bestand is al een take; uit de Clips is het die take zelf). Het geluid
  staat dus waar elke take staat (projectmap of de opslag van deze computer), nooit op de server.
- `mode`: `oneshot` (het hele stuk, noot-uit doet niets, geen toonhoogte over het toetsenbord), `classic` (toonhoogte
  vanaf `root`, loop, ADSR, filter) of `slice` (stukje *i* op noot 36 + *i*, C2 bij C4 = 60, elk stukje als one-shot).
- `start`/`end` in seconden van de take; `loop` { on, start, end } in seconden; `adsr` { a, d, s, r } (ms, ms, 0 tot 1,
  ms); `filter` { cutoff (Hz, 20000 is uit), res (0 tot 1) }; `gain` in dB; `slices` (seconden, uit de transiënten van de
  motor, `engine_take_transients`, of met de hand).

### In de motor (`engine/src/sampler.rs`)

- `InstrumentSpec::Sampler` met dezelfde velden; `SamplerSound` (in een `Arc`, gemaakt in `set_arrangement`, nooit op de
  audiothread) heeft het geluid in het geheugen (een take die van schijf speelt wordt dan één keer helemaal gelezen,
  hoogstens 10 minuten) en de instellingen in monsters.
- Een noot is een stem: positie = start + t × snelheid (snelheid 2^((noot − root)/12) in classic, 1 anders), 4-punts
  Hermite-interpolatie, in een lus terug naar de lus-start; ADSR rechtlijnig met minstens 2 ms aan- en uitloop (geen
  tik); filter een biquad-laagdoorlaat (RBJ) per stem, coëfficiënten één keer per stem.
- **Toestand en sprongen**: het filter is de enige toestand. Die staat per noot in de plan (vooraf gemaakt, `UnsafeCell`:
  één thread rekent een spoor per buffer). Loopt het afspelen door, dan loopt het filter door; na een sprong of een nieuw
  arrangement begint het filter van een noot die al klinkt bij nul. De export rekent aan één stuk, dus die is exact.
- **Live spelen** (keyboard, musical typing): `LiveTarget` krijgt naast `synth` ook `sampler` (de `Arc`); de stemmen in
  `midiin.rs` hebben hun eigen filtertoestand. Geen allocatie op de audiothread: de `Arc` wordt alleen gekloond.
- Export, freeze en bounce gaan via de motor (`usesMidi` telt een sampler mee), dus ze klinken als het afspelen.

### Gelijk houden

- `cargo test -p ohmydaw-engine sampler::`: in stukjes is hetzelfde als in één keer, een noot begint en eindigt zonder
  tik, de lus, de modi, het filter.
- `verify:parity` variant `sampler`: een proefproject met drie samplers (classic met lus en filter, one-shot, slice), via
  de motor en via een losse rekensom in `scripts/parity.mjs` (zoals de synth), onder -50 dB.
- `scripts/verify-sampler.ts` (in `verify:theory`): `cleanSampler`, noot naar stukje, de spec.
- `.qa-out/site/sampler.mjs`: een sample uit de browser op een spoorkop slepen maakt een sampler, het venster, modus
  wisselen, de spec naar de motor.

### Scherm

- **Maken**: een sample uit de Browser of een take uit de Clips op een **spoorkop** slepen (op de baan blijft het een
  region, zoals nu); in de Browser onder Instruments "Sampler" (leeg, slepen of kiezen); het instrumentmenu "Sampler".
- **Venster** `SamplerWindow.tsx`: golfvorm met start, eind en lus (slepen), modus (One-shot, Classic, Slice), root,
  ADSR, filter, gain; in Slice de streepjes en "Detect slices". Een sample erop slepen vervangt het geluid.

### Gebouwd (app 0.159.0, Sampler)

Zoals hierboven. Twee keuzes onderweg: de spoorkop is de plek om te slepen (op de baan blijft het een region, met een
lichtende kop als je erboven bent); noot 36 heet in OhMyDAW C2 (C4 = 60), waar Simpler hem C1 noemt. Live spelen gaat via
`LiveTargets::sounds` (een `LiveTarget` blijft Copy met een index; elke stem houdt een kloon van de `Arc` en zijn eigen
filtertoestand). Gemeten: `verify:parity` variant `sampler` -99,8 dB (zonder de losse rekensom -0,7 dB: de sampler klinkt
echt). Testen: `cargo test -p ohmydaw-engine sampler::`, `scripts/verify-sampler.ts`, `.qa-out/site/sampler.mjs`.

## 2. Drum-pads met samples

`Pad` (drums.ts) krijgt `sample?: { take, start?, end? }` en `pitch` (halve tonen), `decay` (ms, 0 is de hele sample),
`choke` (groep 1 tot 8). Een pad met een sample speelt dat in plaats van de gerekende klank. De kit klinkt nu als stem
(`renderStem` in bounce.ts, gedeeld met de export), dus de samples komen daar: dezelfde Hermite-interpolatie en
dezelfde choke-regel. Slepen op een pad in de sequencer zet het sample; rechtsklik op het pad: Pitch, Decay, Choke,
Remove sample. MIDI-blokken spelen ze via de GM-map zoals nu. Test: `verify:parity` variant met sample-pads,
`.qa-out/site/drumsamples.mjs`.

### Gebouwd (app 0.162.0, Sample-pads)

Zoals hierboven, in `drumPlay.ts`: `loadKitSamples` zet de samples klaar (export, afspelen, voorluisteren), `padBuffer`
kiest sample of gerekende klank, `applyDecay` laat een slag in `decay` ms rechtlijnig uitsterven, een choke-groep kapt de
vorige slag van de groep in 5 ms af (een eigen gain per slag); zonder choke-groep blijft de oude hi-hat-regel. Omdat de
export en de stem voor de motor dezelfde `scheduleDrums` gebruiken is er niets apart voor de motor nodig: `verify:parity`
variant `drumsamples` -96 dB, met een andere stemafdruk dan de gerekende kit. Slepen op de padnaam (Browser, Clips, bestand;
`takeFromDrop` in EditWindow), rechtsklik op de padnaam: Decay, Choke, Remove sample. Test: `.qa-out/site/drumsamples.mjs`.

## 3. Audio naar MIDI

Regionmenu (en spoorkop) "Convert to MIDI": Melody, Drums, Chords. Altijd een nieuw spoor onder het origineel met één
MIDI-blok over de lengte van de region, één undo-stap.

- **Melody**: de toonhoogtemeting van Edit pitch (`pitchedit.rs`, noten met begin, eind, toonhoogte), afgerond op
  halve tonen, aanslag uit de luidheid.
- **Drums**: de transiënten van de motor (`transients.rs`), per aanslag het spectrum van de eerste 30 ms: laag (kick,
  36), midden met ruis (snare, 38), hoog (hi-hat, 42); het nieuwe spoor krijgt de kit.
- **Chords**: Detect chords (`chordDetect.ts`, per tel of per maat) wordt akkoorden als noten (grondtoon in de bas,
  drieklank erboven), plus de akkoorden in de Chords-liniaal als die leeg is.
- Rekenwerk zonder React in `src/lib/audioToMidi.ts` (in `verify:theory` met gemaakte signalen: een toonladder van
  sinussen, een kick/snare/hat-patroon, een akkoordenreeks).

### Gebouwd (app 0.163.0, To MIDI)

Regionmenu, rij "To MIDI": Melody, Drums, Chords (`convertToMidi` in EditWindow, rekenwerk in `src/lib/audioToMidi.ts`). Het
nieuwe spoor komt onder het origineel, met één MIDI-blok over de region (Melody: synth Keys, Chords: synth Pad, Drums: de
kit), één undo-stap "Convert to MIDI". Drums: de take wordt op 22050 Hz mono gezet (`CLASSIFY_SR`) en per aanslag de eerste
30 ms gemeten: veel energie onder 150 Hz is een kick, een heldere klank (energie van het verschil tussen opeenvolgende
monsters gedeeld door de energie, boven 2,2) een hi-hat, de rest een snare. Melody en Drums hebben de motor nodig (de
meting en de aanslagen), Chords werkt ook zonder. Testen: `scripts/verify-audiotomidi.ts` (een toonladder, gemaakte
kick/snare/hi-hat, een akkoordenreeks), `.qa-out/site/tomidi.mjs`.

## Nog niet

Audio naar MIDI met meer drumsoorten (toms, bekkens) en een eigen gevoeligheid, melodie met aanslag uit de luidheid,
meerdere samples per instrument (zones, velocity-lagen), opnemen in de sampler (Recorder), warpen in de sampler,
filterenvelope en LFO in de sampler (modulatoren werken wel op het spoor), polyfone aftertouch.
