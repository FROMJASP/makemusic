# Sidechain

Gebouwd op 3-12-2026 (app 0.49.0). Een compressor (de eigen of een plug-in van anderen) luistert naar een
ander spoor in plaats van naar zijn eigen ingang: de kick laat de bas duiken, een stem laat de muziek
zakken.

## Wat het is

`Effect.sidechain?: { from: string; pre?: boolean }` op een insert van een spoor (`takesKey`: alleen `comp`
en `plugin`). De sleutel is het signaal van spoor `from`:

- **post fader** (standaard): na zijn fader en volumelijn, vóór de pan;
- **pre fader** (`pre`): na zijn inserts en fase, vóór de fader.

Zoals een send van 0 dB zonder pan: een gedempt spoor (of niet te horen door solo elders) geeft geen
sleutel. Een stille sleutel maak je met een aux met de fader dicht en `pre`: stuur de kick naar de aux, en
neem de sleutel van de aux. Op de master kan geen sidechain.

## Graaf, volgorde, kringen

Een sleutel is een rand in dezelfde graaf als groepen en sends (`routing` in `src/lib/sends.ts`, `Routing`
in `engine/src/arrange.rs`, zelfde regels): eerst leden naar hun groep, dan sleutels (spoor- en
insertvolgorde), dan sends. Wat een kring zou sluiten telt niet (wie eerst komt wint); een uitgezette
insert telt niet. `canKey` zegt in het scherm of een sleutel mag: niet van jezelf, geen kring, en geen
bestaande send of sleutel wegduwen. `routedKeys` geeft wat geldt, `routedInserts` de inserts met een
niet-geldende sidechain eraf (die compressor luistert dan naar zichzelf, in alle drie de paden gelijk).
`routeOrder` telt sleutels mee: het sleutelspoor rekent eerst.

## Drie paden die gelijk klinken

- **Motor**: een spoor met een geldende sleutel wordt een bus (busbuffer, laag na zijn sleutelspoor). Het
  sleutelspoor schrijft in `route` (na de sends) in een sleutelvak (`Mixdown::key_l/key_r`, `MAX_KEYS` 32,
  per (spoor, sleutelspoor, pre) één vak, `KeyPlan`), met de compensatie van een send: vertraaglijn van
  het verschil tussen zijn uitgang en de ingang van het spoor met de compressor (`out_adv` telt sleutels
  mee). De keten van zo'n bus rekent met `run_chain_keyed`/`Keys`; een keten met een sleutel gaat niet in
  de bundel van stap 6c. De compressor: `Compressor::process_keyed` (de omhullende volgt de sleutel, het
  geluid komt 6 ms later), rekent ook door als alleen de sleutel klinkt.
- **Mixer en export**: Web Audio heeft geen compressor met sleutel. `src/lib/keyComp.ts` is dezelfde
  rekensom als AudioWorklet (ingang 0 geluid, ingang 1 sleutel, regel voor regel naar
  `engine/src/fx/compressor.rs`, met `Math.fround`), geladen via een Blob-URL in `getMixer` en in elke
  export (`loadKeyComp`). Zonder sidechain blijft het de DynamicsCompressorNode. `keyInputs` geeft de
  sleutel-ingangen van een keten; de mixer en `strip()` in bounce.ts verbinden de pre- of post-tap van het
  sleutelspoor ermee. Een stem neemt de sleutelsporen mee zonder ze te laten horen (`side` in `render`).
- **Plug-ins van anderen**: de tweede ingangsbus. Gedeeld geheugen VERSION 5: per vak twee banen meer
  (4 en 5, sleutel links en rechts) en vlag `key_channels`. `Bridge::process_keyed` vult ze; een rij
  plug-ins met een sleutel gaat los (niet in één verzoek). Hosts: CLAP ingangspoort 1 (`side_port`),
  VST3 ingangsbus 1 (stereo gevraagd en aangezet, `numInputs` 2), AU ingangselement 1 (stroomformaat en
  render-callback). Zonder sleutel bij een verzoek krijgt de bus stilte. `Loaded.sidechain` en
  `PluginLoad.sidechain` zeggen hoeveel kanalen de sidechain heeft; het effectvenster toont de keuze bij
  een plug-in alleen als die er een heeft.

## Kiezen

In het effectvenster (`FxWindow`, prop `keys`): een rij Sidechain met een keuzelijst (Off en de sporen;
een kring staat grijs) en een knop Pre. Geen uitleg in de UI.

## Testen

- `pnpm verify:theory`: graaf, kringen, volgorde, `canKey`, `routedInserts`.
- `cargo test -p ohmydaw-engine`: `de_sleutel_laat_een_zacht_signaal_duiken` (compressor),
  `sidechain_laat_de_bas_duiken_op_de_kick` (pre/post, beide spoorvolgordes), `een_sidechain_in_een_kring_telt_niet`.
- `pnpm verify:parity` variant `sidechain`: gitaar (mono, in een groep, met een lijn op de drempel) op de
  drums post fader, zang op een stille aux pre fader, een geweigerde kring. Haalt -85 dB (zonder sleutel
  scheelt het geluid -1 dB, dus de sleutel doet echt iets).
- `cargo run --release -p ohmydaw-engine --example sidechain [-- <plug-in>]`: bas met de sleutel van een
  ruis-kick door de hele motor, met en zonder (eigen compressor: -7,4 dB).
- `cargo run -p ohmydaw-plugins --example sidechain [-- <plug-in>]`: welke plug-ins een sidechain hebben,
  en met een naam het verschil met en zonder sleutel. `STATE=1` bewaart de toestand in
  `/tmp/omd-state-<formaat>.bin`, `STATE_IN=<bestand>` begint ermee.
- Bewezen met Surge XT Effects (CLAP en VST3, sidechain 2 kanalen) op de vocoder: zet in de toestand
  `fxt="1"` op `fxt="10"` (JUCE-blok "VC2!" plus lengte; bij VST3 binnen ons "OMV3"-blok). Zonder sleutel
  twee keer exact hetzelfde, met sleutel anders. Geen AU met sidechain op de Mini (de AU van Surge staat
  niet in de registry; Apple's eigen AU's hebben er geen), dus het AU-pad is gebouwd maar niet met geluid
  bewezen.
- Headless: `.qa-out/site/sidechain.mjs` (kiezen, kring grijs, pre, herladen, uit).

## Nog niet

Sidechain op de master, een sleutel van de ingang tijdens meeluisteren, de eigen limiter, gate of EQ met
sleutel, een teken op het insertvakje.
