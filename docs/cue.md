# Cue-mixen

Een koptelefoonmix op een eigen uitgangspaar van de kaart (stap 5 uit `docs/gaten.md`), zoals in Pro Tools en REAPER.
Alleen in de app (de motor); de browser kent geen uitgangen naast de master.

## Twee manieren

- **Een spoor naar een uitgangspaar**: het vak onder de ingang in de mixer (`.slot.outsel`) of het rechtsklikmenu van
  een strook (kop OUTPUT): Master of Out 3-4, Out 5-6, ... `TrackSpec.output` is het eerste kanaal (vanaf nul, dus 2 is
  Out 3-4). Vaak een aux die sends ontvangt: dat is dan de cue-mix. Een lid van een groep speelt in zijn groep, dus het
  menu staat er niet bij.
- **Een send naar een uitgangspaar**: het sendmenu toont na de sporen de uitgangsparen; het doel is `out:<kanaal>`. Een
  nieuwe cue-send begint pre fader, zodat de mix van de muzikant niet meebeweegt met de fader van de technicus.

Hooguit vier paren tegelijk (`MAX_CUES`, in `src/lib/cue.ts` en `engine/src/arrange.rs`). Het menu toont alleen paren
die de kaart heeft (`outputPairs`, uit `RunningInfo.outputChannels`).

## In de motor

- `TrackSpec.out` (spoor) en sends met `to: "out:<n>"`; `Arrangement.cues` is de lijst kanalen (uniek, op volgorde).
- `Mixdown` heeft per cue een stereobuffer (`cue_l`/`cue_r`); `route` schrijft de uitgang van een cue-spoor en cue-sends
  daarin in plaats van in de master. Geen masterketen, geen masterfader. PDC: een cue telt als uitgang zonder master-
  latentie (`main_adv`, `send_adv`), dus alles in de cue ligt gelijk met elkaar.
- `Player.cue` krijgt de buffers per stuk, met de in- en uitfade; de rekenthread zet ze in het `Frame` (`cue`) en de
  uitgang leest ze met `pull_cues` en schrijft ze op hun kanalen (alleen als de kaart die heeft).
- **Meeluisteren** volgt mee (`monitor.rs`): `MonitorSpec.cues` (kanaal, volume, pan) en `main`. Een spoor dat zelf in
  een cue speelt luistert daar mee en niet in de master; een cue-send luistert mee met zijn eigen niveau (post fader plus
  de fader). De ingangsthread schrijft per frame `STRIDE` (2 + 2 per cue) getallen in de ring.

## Export

Een cue is voor de opname, niet voor de mix: wat in een cue speelt zit niet in de export (de motor-bounce neemt de
cue-buffers niet mee, de browserexport laat een cue-spoor niet naar de master gaan).

## Testen

- `cargo test -p ohmydaw-engine cue_mix_naar_een_uitgangspaar meeluisteren_in_een_cue_mix`
- `npx tsx scripts/verify-cue.ts` (in `verify:theory`)
- `.qa-out/site/cue.mjs` (nagebootste kaart met 8 uitgangen; `DEVLOG=1` maakt het devlog-beeld)

## Nog niet

- Live MIDI bij stilstand (`render_live`) speelt een cue-spoor nog in de master.
- De stem van een spoor dat in een cue speelt is stil in een export met stems.
- Verandert het arrangement tijdens het afspelen, dan kan een cue heel even op het oude paar klinken (de ring heeft al
  vooruit gerekend).
