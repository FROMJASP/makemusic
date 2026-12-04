# Videospoor

3-12-2026, app 0.58.0. Opnemen bij beeld: voice-over, nasynchronisatie (ADR) en
filmmuziek, zoals in Pro Tools en Logic. Voor de cursisten van Stemacteren.

## Wat het is

- **Eén video per project** (`SongData.video`, type `VideoRef` in `src/lib/video.ts`),
  zoals Pro Tools één videospoor heeft. Een nieuwe video vervangt de oude; het
  geluidsspoor van de oude blijft staan.
- **Importeren**: + New track > Import video…, het commando `importVideo` (File-menu
  op de Mac, een eigen toets in Keys), of een mp4/mov op een spoor slepen
  (`isVideoFile` in `importFiles`).
- **Het bestand zit in het project**: projectmap `Video/` (`project_audio_write` met
  map `Video`, de crate `ohmydaw-project` staat die map toe; apps van voor 0.58.0
  weigeren hem, dan gaat het naar `Audio Files`), anders de browseropslag onder
  `video:<id>`. Het project verwijst ernaar (`file` of het id).
- **Uit het bestand** (`src/lib/mp4info.ts`, zonder decoderen): framerate uit `stts`
  van het beeldspoor (29.97 als 30000/1001), maat uit `tkhd`, lengte, en de timecode
  van het eerste beeld uit een tmcd-spoor (ook drop-frame). Werkt voor mp4 en mov,
  ook als `moov` achteraan staat. Klopt de framerate niet: rechtsklik op het spoor.
- **Geluid**: de browser decodeert het geluid van de video (`decodeAudioData`), dat
  wordt een 24-bit wav-take op een nieuw spoor "<naam> (audio)", record safe, op de
  plek van de video. Los te dempen (M op dat spoor of op het videospoor). Het speelt
  via de motor zoals elke take.

## Beeld volgt de klok

- `showPos` in EditWindow zet bij elke stand van de playhead `setVideoClock(seconden,
  speelt)`. Tijdens afspelen komt die van de motor (`watchEngine`, elk beeld, met de
  vertraging van de uitgang eraf), in de browser van `playBars`.
- `VideoView` (`VideoWindow.tsx`) is een stil `<video>`-element dat elk beeld de klok
  leest (`videoClockNow`, loopt tussen twee meldingen hooguit 250 ms door):
  - stilstand: precies het beeld op de cursor (midden van dat beeld);
  - afspelen: kleine verschillen met de snelheid (0,75 tot 1,25), vanaf drie beelden
    (minstens 0,12 s) een sprong. Een sprong mikt vooruit met hoe lang zoeken duurt
    (gemeten bij elk `seeked`), zodat het beeld daarna niet achterloopt;
  - voor het begin of na het eind van de video: zwart.
- Geen eigen decoder in Rust: de WebView (WKWebView op de Mac, WebView2, WebKitGTK)
  speelt H.264 zelf.
- **Venster**: zwevend (`VideoFloat`, te verslepen via `useDragWindow("video")`, rechtsonder
  breder of smaller, breedte in `ohmydaw-video-width`) of in het zijpaneel (tab VIDEO).
  `StudioState.videoWin`: `float`, `dock` of `off`. Staat hij in het zijpaneel maar is
  dat niet te zien (Mix, paneel dicht, andere tab), dan zweeft hij. Het venster staat
  buiten de Edit/Mix-tak. Timecode onderin het beeld.
- **Workspace**: `WorkspaceStudio.video` (`float` of `dock`). Voice-over zet hem in het
  zijpaneel en maakt dat 440 px breed.

## Videospoor op de tijdlijn

- `VideoLane.tsx`: vaste baan onder Always recording (`__video` in `hiddenLanes` en
  `pseudoHeights`). Eén canvas zo breed als het beeld (sticky), miniaturen als tegels
  vanaf het begin van de video, alleen wat te zien is.
- Miniaturen (`Thumbs` in video.ts): een verborgen `<video>` zoekt en tekent op kleine
  canvassen, om de 0,5 s (langere video's: hoogstens 600), eerst grof dan fijn.
- `VideoRef.start` is in **seconden**, niet in maten: beeld volgt de klok, ook bij
  tempowisselingen. Slepen in de onderste helft verschuift op hele beelden; de region
  met het geluid schuift mee (`moveVideo`). Bovenste helft: cursor en selectie.
- Rechtsklik: venster aan/uit, zwevend of zijpaneel, framerate, start op de cursor of op 0,
  verbergen, video weghalen. Dubbelklik opent het venster.

## Opnemen op beeld

- **Timecode** uu:mm:ss:ff (drop-frame met `;`) in het beeld en op het videoblok:
  die van het bestand (tmcd) plus het beeld op de playhead (`timecodeAt`).
- **Piepjes** (Record-menu, "Beeps before record", `StudioState.beeps`): drie tonen van
  1 kHz, 80 ms, één per seconde; de vierde tel is het opnamepunt. Een los spoor
  `__beeps` in de spec van de motor (`addBeeps`, sample `beepPcm`), dus op de uitgang
  van je geluidskaart en op het monster gelijk. De pre-roll is dan minstens 3 s. Alleen
  via de motor (de browserstudio krijgt geen nieuwe geluidsfuncties).

## Export

De gewone export is alleen geluid: hij ziet het geluidsspoor van de video als elk ander
spoor. Beeld plus mix als één bestand: rechtsklik op het videospoor > Export video with mix…
(app 0.196.0, alles in `docs/videoexport.md`): een .mov met het beeld ongewijzigd en de mix als
PCM. Nog niet: meer dan één video, streamers en
punches, timecode als liniaal, een video uit een projectmap streamen in plaats van het
hele bestand te laden (nu leest het scherm het hele bestand via `project_audio_read`;
groot werkt, maar kost geheugen), het geluid van lange video's zonder alles te decoderen.

## Testen

- `pnpm verify:theory` draait `scripts/verify-video.ts`: timecode (ook DF), beeld op een
  plek, een met de hand gebouwde moov (fps, maat, tmcd), de piepjes.
- `cargo test` in `project/`: de map `Video` (schrijven, lezen, nooit opruimen).
- Headless: `node .qa-out/site/video.mjs` (Chrome vanwege H.264; maakt testvideo's met
  ffmpeg): import, miniaturen, geluidsspoor, beeld op de cursor bij stilstand, afspelen
  en springen binnen een beeld (per getoond beeld gemeten met `requestVideoFrameCallback`),
  Mix, zijpaneel, verschuiven met geluid, herladen, timecode uit een mov.
