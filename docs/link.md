# Ableton Link

Ableton Link (3-12-2026, app 0.71.0) laat OhMyDAW tempo, maat (phase) en start/stop
delen met andere apps op hetzelfde netwerk: Ableton Live, Logic, Bitwig, Reason, Traktor,
en veel iOS-apps. Max for Live kan niet: dat draait alleen binnen Live zelf.

## Licentie

De Link-SDK van Ableton staat onder **GPL-2.0-or-later**. OhMyDAW is
**AGPL-3.0-or-later**. Dat gaat samen: "or later" betekent dat we de SDK onder GPL-3.0
mogen gebruiken, en GPL-3.0 sectie 13 staat uitdrukkelijk toe om GPL-3.0-code samen te
voegen met AGPL-3.0-code in één werk (en omgekeerd: AGPL-3.0 sectie 13). Het geheel
blijft AGPL; de SDK-delen houden hun GPL-voorwaarden. Een gesloten versie van OhMyDAW
zou een aparte licentie van Ableton nodig hebben (link-devs@ableton.com), maar die
bestaat niet. De SDK haalt asio-standalone mee (Boost Software License 1.0, verenigbaar).

We gebruiken de SDK via de crate [`rusty_link`](https://github.com/anzbert/rusty_link)
(0.4.9, GPL-2.0-or-later): Rust-bindings op de officiële C-schil `abl_link` uit de SDK
zelf, met de SDK als broncode in de crate (CMake bouwt hem, bindgen maakt de bindings).
Bouwen vraagt dus CMake en libclang (op de Mini en de GitHub-runners aanwezig). Zie
`THIRD-PARTY-LICENSES.md`.

## Wat de gebruiker ziet

- **LINK** in de gereedschapsbalk (blok `link` in `TOOL_ITEMS`/`TOOL_BLOCKS`, standaard links
  naast het tempo, aan of uit en te verslepen in Customize toolbar). Alleen in de app.
- Klik zet Link aan of uit. Aan: het vak licht op, met het aantal andere apps als klein getal.
- Rechtsklik: **Link** en **Start/Stop Sync** (standaard aan).
- Per computer bewaard (`ohmydaw-link` in localStorage); bij het openen van de studio gaat
  Link weer aan als hij aan stond.
- Ben je alleen in de sessie als je Link aanzet, dan neemt de sessie het tempo van het
  project over (op de cursor). Zijn er al anderen, dan volg je hun tempo (zoals in Live).

## Hoe het werkt

### De sessie
Eén sessie per proces (`engine/src/link.rs`, `session()`), los van de motor: een herstart
van de motor (andere kaart, Low Latency Mode) laat de sessie staan. Commando's in
`src-tauri/src/link.rs`: `engine_link_set(on, startStop)`, `engine_link_status`,
`engine_link_tempo(bpm)`, `engine_set_tempo_live(map, end, looped)`. Het scherm vraagt de
stand 10 keer per seconde op (`src/lib/link.ts`, één gedeelde poll voor alle onderdelen).

### Wanneer klinkt een monster?
Link denkt in tijd op de klok van de computer, de motor in monsters. Bij elke buffer zet de
uitgang neer wanneer zijn eerste monster te horen is: de klok van Link nu plus de
vertraging van de uitgang (`cpal`: playback min callback), en hoeveel monsters van deze
start er al klonken (`Feed::publish`, `Shared::publish_heard`, zonder slot: een teller
ervoor en erna). De rekenthread rekent vooruit (stap 7 van `docs/zware-sessies.md`), maar
weet zo van elk monster in de ring wanneer het klinkt (`Shared::heard_at`).

### Starten op de maat
Bij een start met Link aan wacht de rekenthread in stilte tot de phase van Link op de plek
van het stuk in zijn maat uitkomt (`Follow::wait_frames`, `wait_beats`): begin je op een
maat, dan begint het stuk op de volgende maat van de sessie, zoals in Live. Het aftellen
komt erna en telt mee (het begin na het aftellen valt op de maat). De stilte telt voor de
uitgang als aftellen (`Meta.count`), dus klok, playhead en opnemen kloppen. Het quantum is
de maat in kwartnoten op die plek: 4 in 4/4, 3 in 3/4 en 6/8, 3,5 in 7/8.

### Meelopen
Per blok (~8 ms) vergelijkt de rekenthread de plek van het stuk in de maat met de phase
van Link op het moment dat dat blok klinkt (`Follow::step`, `phase_error`, binnen een halve
maat). Wat het verschil wegwerkt (`nudge`):

- minder dan een monster: niets;
- tot 20 ms: per blok een kwart van het verschil, hooguit 4 monsters (bij 48 kHz kan de
  motor zo 1000 ppm klokverschil van de kaart bijhouden, een kaart zit meestal onder 100);
- meer dan 20 ms (Link aangezet tijdens het spelen, iemand verschuift de sessie): in één
  keer springen (`jumps` in de status).

De klik vangt een tik op die door bijschuiven net overgeslagen zou worden
(`NUDGE_SLACK` in `click.rs`). Het eerste blok na een start schuift niet (het wachten zette
het al goed). Alles in de rekenthread: geen slot en geen allocatie (`capture_audio_session_state`
en `commit_audio_session_state` zijn daarvoor gemaakt; de `SessionState` wordt vooraf
gemaakt).

### Tempo
- **Van de sessie naar OhMyDAW**: zolang Link aan staat speelt het stuk in het tempo van
  de sessie. Het scherm rekent de tempokaart dan met dat ene tempo (`linkBpm`, `linked()` in
  EditWindow: `tmap`, `rtime`, de spec voor de motor en de stems), de tijdbalk en de
  tempoweergave volgen. Verandert het tempo tijdens het spelen, dan krijgt de motor de nieuwe
  kaart met `set_tempo_live`: de rekenthread houdt de plek vast in kwartnoten (`q_next`,
  `tempo_gen`), eind en lus komen in monsters van het nieuwe tempo mee, daarna komen de
  regions opnieuw. Geen herstart, geen gat.
- **Van OhMyDAW naar de sessie**: een tempo dat je in het project zet (tempoveld, TAP,
  tempoliniaal) gaat naar de sessie (het tempo op de cursor). Dat is een gewone wijziging
  van het project, met undo.

### Tempowisselingen in het project
Link kent één tempo voor iedereen. Daarom: **zolang Link aan staat, gelden de tempopunten
van het project niet**. Het hele stuk speelt in het tempo van de sessie; ramps en
tempowissels worden overgeslagen. De maatsoortwisselingen blijven wel: die bepalen het
quantum, dus een 7/8-maat in het stuk is 3,5 tel in de sessie. Het project zelf verandert
niet: zet je Link uit, dan is je tempokaart er weer precies zoals hij was. Wat met Link aan
als tempo binnenkomt wordt ook niet bewaard; alleen een tempo dat je zelf zet. Exporteren
gebruikt altijd de tempokaart van het project, niet die van Link.

### Start/stop
Met Start/Stop Sync:
- Play in OhMyDAW zet de sessie op spelen, met als moment het begin op de maat
  (`set_is_playing` in `wait_frames`); Stop zet hem op stop (`Engine::stop`).
- Start een ander, dan start OhMyDAW vanaf de cursor (en wacht op de maat); stopt een ander,
  dan stopt OhMyDAW. Niet tijdens opnemen: een opname stopt nooit door een ander.

## Metingen (Mini, 3-12-2026)

`cargo run --release -p ohmydaw-engine --example link_sync -- <seconden> <buffer> <uitgang ms>`,
met `DRIFT_PPM=<n>` voor een kaart die niet precies op de klok van de computer loopt.
Twee processen op de Mini: het tweede is een gewone Link-deelnemer (zoals een andere app) op
117 BPM die halverwege naar 125,19 BPM gaat. Het eerste laat een nagebootste motor
(`Simulated`, met de echte rekenthread en een uitgang met vertraging) de klik spelen en Link
volgen; in het geluid wordt elke tik gezocht en vergeleken met de tellen van de sessie op het
moment dat hij te horen is. 30 s per regel, 55 tikken.

| Buffer | Uitgang | Kaart | Tikken naast de tel: gemiddeld / meeste | Na de tempowissel (2 s): meeste | Eerste tik |
|---|---|---|---|---|---|
| 32 | 3 ms | 0 ppm | +0,022 / 0,033 ms | 0,107 ms | phase +0,0000 |
| 128 | 5 ms | +300 ppm | +0,037 / 0,051 ms | 0,048 ms | phase +0,0006 |
| 512 | 12 ms | -300 ppm | -0,000 / 0,017 ms | 1,063 ms | phase -0,0005 |
| 1024 | 20 ms | +1000 ppm | +0,177 / 0,191 ms | 3,644 ms | phase +0,0018 |

- **De twee processen** zijn het over wanneer een tel valt eens tot op 0,002 ms (68 tot 69
  vergelijkingen per run).
- **De tikken** vallen gemiddeld binnen 0,04 ms van de tel van Link, ook met een kaart die
  300 ppm afwijkt. Bij een extreme kaart (1000 ppm, tien keer meer dan normaal) loopt het
  bijschuiven 0,18 ms achter.
- **De eerste tik** (maat 1 van het stuk) valt op phase 0 van Link (binnen 0,002 tel): het
  wachten op de maat klopt.
- **Na een tempowissel** klinkt nog wat al vooruit uitgerekend was (een paar blokken plus de
  tijd tot de volgende poll van het scherm), daarna is hij weer binnen 0,05 ms. Het meeste
  bij een grote buffer: 3,6 ms bij 1024 monsters.
- Geen enkele sprong nodig in deze runs.

Ter vergelijking: Ableton noemt voor Link een nauwkeurigheid van "a few milliseconds" en
vraagt apps de uitgangsvertraging mee te rekenen; dat doet de motor.

Tests zonder netwerk: `link::` (phase, wachten, bijschuiven) en
`anticipate::link_weet_wanneer_een_monster_klinkt` in `pnpm test:engine`. Headless scherm:
`.qa-out/site/link.mjs` (nagebootste app: knop, aantal apps, tempo van de sessie,
rechtsklikmenu, start en stop van een ander, tempo naar de sessie, na herladen weer aan).

## Nog niet

- In de echte app tegen Live of een iOS-app op een ander apparaat nagelopen (de Mini heeft
  geen geluid aan zich hangen).
- Opnemen terwijl het tempo van de sessie verandert: de take komt goed op schijf, maar ligt
  op de tijdbalk in het tempo van het begin.
- Lussen die geen hele maten lang zijn: de motor schuift na elke ronde terug naar de phase
  van Link (in één keer als het meer dan 20 ms is).
