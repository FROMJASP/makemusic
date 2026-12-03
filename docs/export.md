# Exporteren (app 0.66.0)

Jasper, 3-12-2026: "export scherm moet trouwens echt flink beter ontworpen worden ... selectie
kunnen exporten, multitracks voor de mixing fase, export voor master, de final master".
Ontwerpbord `export-1` in de hub (`.qa-out/designs/export/board.html`).

## Het venster

`src/components/studio/ExportWindow.tsx` (stijl `.x*` in studio.css, teksten `src/i18n/export.ts`).
Bovenaan vier doelen, daaronder alleen wat bij dat doel hoort, onderin naam, map en de knop.
Opent via het menu Export of Mod+Alt+B, in Edit en Mix.

| Doel | Wat eruit komt | Eigen keuzes |
|---|---|---|
| **Mix** | één bestand, zoals je hoort | normaliseren (uit, piek, LUFS met plafond), klik mee |
| **Stems** | per spoor of per groep, allemaal vanaf hetzelfde nulpunt en even lang | droog/nat, de mix erbij, klik erbij, zip |
| **Premaster** | de mix met headroom voor de mastering | piek op -6 dBFS (instelbaar), limiters op de master overslaan; standaard 32 bit float |
| **Master** | de final master | Podcast -16, Streaming -14, Broadcast -23 of eigen LUFS, true-peak-plafond; standaard 16 bit 44,1 kHz met dither |

**Bereik**: Song (tot de laatste region), Selection, Loop of Markers (van deel tot en met deel uit
`sections`). Met een selectie opent het venster op Selection. Naklank: uit, 2 s, 5 s of Auto (tot
het onder -90 dBFS is plus 50 ms, hooguit 10 s). Stilte ervoor en erna in seconden.

**Formaat**: WAV 16, 24 of 32 float; AIFF en FLAC 16 of 24; MP3 320, 256 of 192 (alleen 32, 44,1 en
48 kHz). Samplerate: die van het project of 44,1, 48, 88,2, 96 kHz. Stereo of mono ((L+R)/2).
Dither (TPDF) bij 16 bit, uit te zetten.

**Naam**: een sjabloon met `{project}`, `{track}`, `{n}`, `{date}`, `{time}`, `{version}` (telt per
export op, per project) en `{target}`; de knopjes ernaast zetten ze erachter. Time stamp zet datum
en tijd achter de naam. **Map**: Bounces van de projectmap, een gekozen map (systeemvenster, in de
app), of Downloads. Stems in een gekozen map of Bounces: losse bestanden (in een gekozen map in de
submap "<project> stems"); bij Downloads of met Zip één zip. Bestaande bestanden worden nooit
overschreven (" 2" erachter). "Show in Finder/Explorer" na afloop.

**Presets**: elk doel onthoudt zijn laatste instellingen, het hele venster staat in het project
(`SongData.studio.export`, `ExportSettings`). Een workspace met een luidheidsdoel (Voice-over) zet
het doel op Master met dat doel (Podcast -16). Projecten van voor 0.66 worden omgezet (`cleanExport`).

## Hoe het rekent

`src/lib/exportJob.ts` (`runExport`):

1. Welk project klinkt: Stems droog = `drySong` (geen inserts, fader, pan, fase, sends, groepen,
   automation, freeze; instrumenten blijven), Stems nat = `noMaster` (de masterbus kaal: stems zijn
   voor een mixer), Premaster = `bypassLimiters` (de eigen limiter en plug-ins met "limit",
   "maximizer" of L1/L2/L3 in de naam op bypass).
2. Uitrekenen: in de app altijd via de motor (`renderViaEngine` in engineBounce.ts, `BounceJob`:
   plug-ins in hun offline-stand, met PDC), anders via de browser (`renderChannels` in bounce.ts). De
   motor rekent op zijn eigen samplerate, de browser op die van de geluidscontext.
3. Omzetten naar de doelsamplerate met `resampleTo` (audioOut.ts): gevensterde sinc (Kaiser,
   beta 9, 48 doorgangen, afsnijden op 94% van de laagste Nyquist; doorlaat tot ~19,4 kHz bij
   44,1 kHz binnen 0,1 dB, terugvouwen onder -85 dB, nagerekend).
4. Even lang maken (`fitLength`), mono, de nabewerking van het doel (alleen op de mix: piek,
   `applyLoudness` met limiter), stilte ervoor en erna, coderen, wegschrijven.

Stems worden niet genormaliseerd: samen zijn ze de mix (headless getest onder -80 dB verschil).

**Coderen** (`src/lib/audioOut.ts`, zonder browser): WAV (PCM of IEEE float), AIFF (big-endian,
80-bit samplerate), FLAC zelf geschreven (blokken van 4096, constant/vast orde 0-4/letterlijk per
subframe, Rice met verdeling, mid/side als dat kleiner is, CRC-8 en CRC-16; MD5 leeg, dat mag), MP3
met LAME via `@breezystack/lamejs` (LGPL-3.0, alleen geladen bij MP3). Snelheid op de Mini voor
3 min stereo: FLAC 24 bit ~6 s, omzetten 48 naar 44,1 kHz ~3,5 s, WAV 0,3 s.

**Waarom geen AAC**: de patenten op AAC (Via LA) lopen nog en er is geen vrije encoder die we mee
kunnen leveren zonder licentie (FDK-AAC is niet GPL-verenigbaar). WebCodecs heeft AAC in Chromium,
maar niet in het venster van de Mac-app (WKWebView) en Windows WebView2 per versie verschillend.
MP3 kan wel: de laatste MP3-patenten zijn in 2017 verlopen en LAME is LGPL.

**Annuleren** kijkt tussen de stappen (elk deel, elk bestand): een lopende weergave van één deel
maakt hij af. Wat al geschreven is blijft staan.

**Realtime bounce**: niet nodig; de motor laat plug-ins offline rekenen (`BounceJob`), ook plug-ins
die dat zelf niet beter kunnen worden zo aangeroepen als bij afspelen. Een plug-in die alleen in
realtime goed klinkt (zeldzaam, hardware-DSP) zou een echte realtime-export nodig hebben: nog niet.

## App-commando's

`export_pick_folder(title, from)` (systeemvenster, de map mag daarna) en `export_write` (ruwe bytes,
headers `x-dir`, `x-sub`, `x-name`, `x-ext`; `ohmydaw_project::export_write`, atomisch, nooit
overschrijven, submap is één veilige naam). `saveBounce(file, name, reveal)` voor Bounces.

## Testen

- `tsx scripts/verify-export.ts` (in `verify:theory`): bereik, namen, oude instellingen, formaten,
  omzetten (lengte, niveau, toon, terugvouwen, heen en terug), en elk formaat door ffmpeg: WAV, AIFF en
  FLAC monster voor monster gelijk, 32 float exact, MP3 lengte en niveau, dither.
- `cargo test -p ohmydaw-project export_`.
- Headless: `node .qa-out/site/export.mjs [adres]`: elk doel exporteren en het bestand meten
  (lengte = bereik + naklank + stilte, samplerate, bits, kanalen, piek, LUFS, true peak), stems even
  lang en samen de mix, Annuleren, onthouden na herladen, Voice-over op Master -16.

## Nog niet

- Aux-stems via de motor zijn stil (de motor kent `stemAudible` zonder sends); in de browser wel.
- Exporteren op de achtergrond terwijl je doorwerkt; nu wacht het venster.
- Realtime export; AAC (zie boven); BWF-metadata (tijdcode) in WAV.
