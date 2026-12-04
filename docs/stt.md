# Spraak naar tekst

Stand: 4-12-2026. Coördinator (namens Jasper): "Spraak naar tekst voor voice-over (whisper.cpp, lokaal, MIT). Een region
of spoor laten uitschrijven naar het Notes-paneel, met tijden zodat een klik op een zin daarheen springt. Dit is voor de
cursisten van Stemacteren."

## Hoe anderen het doen

| | Hoe |
|---|---|
| **Pro Tools** | geen eigen; via derden (Speechmatics, Simon Says) in de cloud |
| **Logic** | geen; wel in Final Cut (cloud) |
| **Descript / Adobe Audition** | uitschrijven en bewerken als tekst (Audition: cloud, Descript: cloud) |
| **REAPER** | scripts die whisper.cpp aanroepen (lokaal) |
| **DaVinci Resolve** | lokaal, eigen model, tekst als ondertitels met tijden |

## Wat wij bouwen

- **Regionmenu > Transcribe** (en in de kop van een spoor: alle regions van dat spoor). Het geluid gaat nergens heen:
  whisper.cpp draait in de app zelf (MIT), via de crate `whisper-rs` (Unlicense).
- **Model bij eerste gebruik**: `ggml-base.bin` (148 MB, meertalig, dus Nederlands en Engels; de gewichten van OpenAI
  Whisper zijn MIT) wordt van Hugging Face (`ggerganov/whisper.cpp`) gehaald naar de cachemap van de app, met voortgang en
  Annuleren. Nooit in git. Eerst een vraag met de grootte.
- **Uitkomst in Notes**: een notitie "Transcript" (of de bestaande aangevuld), per zin een alinea met een plek
  (`attrs.at`, in maten): een klik springt erheen en tijdens afspelen licht de zin van nu op (dat kon Notes al).
- Taal: automatisch (whisper kiest), later een keuze.

## Hoe

- Crate `stt/` (`ohmydaw-stt`): model downloaden (in stukken, met voortgang en stoppen), geluid naar 16 kHz mono,
  `whisper-rs` draaien, zinnen met begin en eind in seconden terug. Rekent buiten de audiothread, op een eigen thread.
- Commando's in de app-schil (`src-tauri/src/stt.rs`): `stt_status`, `stt_download`, `stt_progress`, `stt_cancel`,
  `stt_transcribe(take, from, to)`.
- Scherm: `src/lib/stt.ts` (zinnen naar een Notes-document, zonder React, `scripts/verify-stt.ts`), `SttProgress.tsx`
  (voortgang en Annuleren).
- Alleen in de app; in de browser een melding.

## Gebouwd (0.145.0)

Zoals hierboven. Gemeten op de Mini met `cargo run -p ohmydaw-stt --example try -- <wav>` op een zin van `say` (Xander,
Nederlands): 4,1 s geluid in 0,5 s (debug), taal vanzelf herkend (nl), tekst bijna goed ("keurze Steamacteren" bij een
synthetische stem). Het model (148 MB) haalde 45 s. Valkuil: `set_abort_callback_safe` van whisper-rs 0.16 geeft de
verkeerde pointer door (whisper stopt meteen met "failed to encode"); daarom een eigen C-callback die een static leest.
Test zonder model: `.qa-out/site/stt.mjs` (nagebootste commando's). Nog niet: taal kiezen, woorden met eigen tijden,
ondertitels exporteren (SRT), stoppen tijdens het laden van het model.
