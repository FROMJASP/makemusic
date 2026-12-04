# Video-export

Stap 6 van de lijst na `docs/gaten.md` (4-12-2026, app 0.196.0). Beeld plus de mix als één bestand, voor VO, ADR en
filmmuziek: de editor krijgt de film terug met het nieuwe geluid eronder.

## Gebruik

Rechtsklik op het videospoor > **Export video with mix…** (alleen in de app, met de video in een projectmap). De mix
wordt gerekend over precies de lengte van de video, vanaf waar hij op de tijdlijn begint (begint hij voor 0, dan
stilte ervoor), met de instellingen van het doel Mix in het exportvenster (normaliseren, de klik), op 48 kHz stereo,
24 bit (of 16, of 32 float als Mix daarop staat). Het bestand komt in `Bounces` als `<project> - <video>.mov`; een
bestaande naam wordt nooit overschreven.

## De keuze: PCM in een .mov

- **Geen AAC.** Daar is een encoder voor nodig; de bruikbare (FDK) heeft een licentie die niet samengaat met AGPL, en
  een eigen AAC-encoder van goede kwaliteit is een project op zich. Dat besloten we al bij de export (`docs/export.md`).
- **Geen ffmpeg in de app.** Een LGPL-build kan wel, maar dan per systeem (macOS twee keer, Windows, Linux) een
  gedeelde bibliotheek van tientallen MB meeleveren, met de plicht de bron en de bouwwijze erbij te geven. Voor alleen
  het samenvoegen van bestaande stromen is dat te veel.
- **Opus in mp4** kan in Chrome, Firefox en VLC, maar niet in Final Cut, Premiere en oudere QuickTime, en we hebben
  geen Opus-encoder.
- **PCM in QuickTime (.mov)**: zonder verlies, en precies wat een editor wil (Final Cut, Premiere, Resolve, Avid,
  QuickTime, VLC lezen het). Het bestand is groter (48 kHz, 24 bit stereo: 17 MB per minuut), maar het beeld is het
  grootste deel.

Het beeld wordt niet opnieuw gecodeerd: elk pakketje gaat byte voor byte mee, dus geen kwaliteitsverlies en geen
codec nodig. H.264, HEVC, ProRes: wat de bron heeft.

## Hoe

`project/src/mux.rs` (crate `ohmydaw-project`), een eigen schrijver van ISO-BMFF-boxen:

1. De bovenste boxen van de bron lezen zonder de `mdat` te laden; `moov` wordt een boom (alleen `moov`, `trak`,
   `mdia`, `minf`, `stbl` gaan open, de rest blijft ruwe bytes). Gefragmenteerde mp4 (`moof`) wordt geweigerd.
2. Sporen met handler `soun` vallen weg (de mix vervangt ze). Beeld, timecode en de rest blijven zoals ze zijn; hun
   chunks (uit `stsc`, `stsz`, `stco`/`co64`) worden in volgorde naar de nieuwe `mdat` gekopieerd en hun `stco` wordt
   een `co64` met de nieuwe plekken.
3. Een nieuw spoor (id = hoogste van de bron plus één): `lpcm` met SoundDescription versie 2 (little-endian, signed
   integer of float, packed), een sample per frame, chunks van een seconde, `mdhd` op de samplerate.
4. `mvhd`: de lengte wordt het langste van beeld en geluid, het volgende spoornummer schuift op.
5. Bestand: `ftyp qt`, een `mdat` met 64-bits grootte (achteraf ingevuld), dan `moov`. Eerst naar `.mov.tmp`, dan
   hernoemen.

Commando `project_video_export` (ruwe wav-bytes, map, video en naam in headers), alleen een video in `Video/` en
alleen naar `Bounces/`. Scherm: `exportVideo` in EditWindow rekent de mix met `runExport` (de motor als die het kan)
en vangt de wav op in plaats van hem te bewaren.

## Testen

- `cargo test -p ohmydaw-project mux`: een met de hand gebouwde bron (beeld in twee chunks, geluid ertussen, timecode):
  elke chunk byte voor byte op zijn nieuwe plek, het geluid van de bron weg, de monsters van de wav ongewijzigd, de
  beschrijving veld voor veld; fouten laten geen bestand achter. Met ffmpeg (als het er is, ook in CI): een echte H.264
  van 2 s, `framemd5` van elk beeldpakketje gelijk aan de bron, het geluid monster voor monster gelijk aan de wav,
  ffprobe ziet h264 en pcm_s24le.
- Met de hand op de Mini met AVFoundation (dus zoals QuickTime en Final Cut): beeld avc1 en geluid lpcm van 2,000 s,
  96000 frames gedecodeerd.
- `.qa-out/site/videoexport.mjs`: nagebootste app; de wav die naar het commando gaat is 48 kHz stereo 24 bit en precies
  4 s, ook als de video voor 0 begint. `DEVLOG=1` maakt `public/devlog/video-export.jpg`.
