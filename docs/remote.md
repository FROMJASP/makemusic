# Remote: OhMyDAW op telefoon en tablet

De desktop-app is de baas. Zet je **Setup > Remote** aan, dan opent de app een kleine
server op je eigen netwerk. Een telefoon of tablet opent die in de browser (geen app uit
een winkel), koppelt één keer met een code, en bedient daarna de studio: transport,
mixer, markers, eigen knoppen en een groot opnamescherm. Het project blijft in de app;
de telefoon krijgt de stand en de meters en stuurt terug wat je doet, net als het losse
Mix-venster (`src/lib/mixLink.ts`).

## Onderdelen

| Waar | Wat |
|---|---|
| `remote/` (crate `ohmydaw-remote`) | de server: HTTP, WebSocket, koppelen, tokens, apparatenlijst. Zonder Tauri, dus testbaar met `--example serve` |
| `src-tauri/src/remote.rs` | de app-schil: aan/uit, instellingen, bestanden uit de app, commando's `remote_*`, events `remote://msg` en `remote://devices` |
| `src/lib/remoteProto.ts` | het protocol in TypeScript: berichten en het binaire meterframe (lezen en schrijven) |
| `src/components/remote/RemoteHost.tsx` | de kant van de studio (alleen het hoofdvenster): stand en meters sturen, handelingen uitvoeren via `controlHost()` |
| `src/components/remote/Phone.tsx` | de telefoonpagina (`/remote/`) |
| `src/components/remote/RemoteSetup.tsx` | Setup > Remote: aan/uit, QR-code, code, apparaten met intrekken |

## Netwerk

- Alleen als Remote aan staat luistert de app, op `0.0.0.0:4848` (bezet: een vrije poort,
  die de app daarna onthoudt). Uit = geen open poort.
- macOS en Windows vragen bij de eerste keer of de app verbindingen van buiten mag
  aannemen. Dat is aan de gebruiker; Setup > Remote zegt erbij dat je "Allow" kiest. Kies
  je "Deny", dan kan geen telefoon erbij (macOS: Systeeminstellingen > Netwerk > Firewall;
  Windows: Firewall > Een app toestaan).
- Gewoon `http://` op je eigen netwerk: geen certificaat mogelijk voor een IP-adres. Alles
  wat ertoe doet (het token) gaat pas na het koppelen over de lijn en geeft alleen toegang
  tot deze ene app; gebruik Remote niet op een netwerk dat je niet vertrouwt.

## Koppelen

1. Setup > Remote > aan. De app toont een QR-code met `http://<ip>:<poort>/#c=<code>`,
   het adres en de code van 6 cijfers. Koppelen staat open zolang dat venster open is
   (en hooguit 10 minuten).
2. De telefoon opent de pagina. Zonder token: het koppelscherm met de naam van het apparaat
   en de code (uit de QR al ingevuld). Bevestigen stuurt `POST /pair`:
   `{ "code": "123456", "name": "iPhone van Jasper" }`.
3. De server antwoordt `200 { "id", "token" }`, of `403` (verkeerde code, of koppelen staat
   dicht) of `429` (te vaak fout: na 5 fouten geldt de code niet meer, de app maakt een nieuwe).
4. De telefoon bewaart het token in `localStorage` (`ohmydaw-remote-token`). De app bewaart
   alleen de sha256 ervan, met id, naam, wanneer gekoppeld en laatst gezien, in
   `remote-devices.json` in de map van de app (0600), niet in het project.
5. Intrekken in Setup > Remote haalt het apparaat uit de lijst en sluit zijn verbinding meteen
   (code 4401). Daarna moet het opnieuw koppelen.

Een token is 32 willekeurige bytes (64 hex). Zonder geldig token komt er niets uit de
server behalve de pagina zelf (dezelfde code als de open broncode): geen stand, geen
meters, geen handelingen.

## HTTP

| Pad | Wat |
|---|---|
| `GET /` | de telefoonpagina (`/remote/` uit de studio-build in de app) |
| `GET /_next/...`, `/remote/...`, `/studio/tablet/...`, `/cursors/...`, iconen | de bestanden van de telefoon- en tabletpagina |
| `GET /manifest.webmanifest` | PWA-manifest (op het beginscherm zetten) |
| `POST /pair` | koppelen, zie boven |
| `GET /ws` | de WebSocket |

Eén verzoek per verbinding (`Connection: close`), kop hooguit 16 KB, body hooguit 4 KB.

## WebSocket `/ws`

Na het openen stuurt het apparaat binnen 5 s als eerste tekstbericht
`{ "t": "auth", "token": "..." }`. Verkeerd of te laat: sluiten met code **4401**.
Goed: de server stuurt `{ "t": "ok", "id": "<apparaat>", "name": "..." }` en daarna de laatst
bekende `state`, `tx` en `cmds` van de app (zodat een nieuw apparaat meteen alles heeft).

Tekst is JSON met een veld `t`; binair is het meterframe. Van een apparaat hooguit 4 MB per bericht;
van de app naar een apparaat geen grens (een heel project met takes past).

### Van de app naar het apparaat

| `t` | Inhoud | Wanneer |
|---|---|---|
| `state` | `{ song, title, strips: RemoteStrip[], markers: {name, bar, color?}[], tempo, sig: [num, den], v: 1 }` | bij elke wijziging (hooguit 10x per seconde) |
| `tx` | `{ playing, recording, loop, click, countIn, rec?: { from: sec, tracks: string[] } }` | bij elke wijziging |
| `cmds` | `{ list: { id, label, group }[] }`: de commando's uit `COMMANDS` (hotkeys.ts) met hun naam | bij het verbinden |
| `none` | er is geen project open (Projects-scherm) | |
| `menu` | antwoord op een menuvraag, zoals `MixMsg` (nog niet: `RemoteHost` stuurt `menu`/`pick` nu door, maar het antwoord gaat nog via mixLink; de tablet sluit dit aan) | |

`RemoteStrip` is die van het losse Mix-venster (`mixLink.ts`): `id`, `name`, `color`, `db`,
`pan`, `kind` (`click`, `track`, `group`, `master`), `muted`, `soloed`, `armed`, `monitoring`,
`inserts`, `sends`, `instrument`, ... De volgorde van `strips` is ook die van het meterframe.

De server onthoudt de laatste `state`, `tx`, `cmds` en `none` en geeft ze aan elk apparaat dat
binnenkomt. Andere berichten gaan alleen naar wie er nu is. De app kan ook één apparaat
aanspreken (`remote_send(text, to)`), bijvoorbeeld voor `menu`.

### Het meterframe (binair, 25 keer per seconde)

Little endian.

| Byte | Wat |
|---|---|
| 0 | `1` (soort: meters) |
| 1 | vlaggen: bit 0 speelt, bit 1 neemt op |
| 2-3 | `n`: aantal stroken (u16) |
| 4-7 | plek in maten (f32, 0 = begin) |
| 8-11 | plek in seconden (f32) |
| 12.. | per strook twee bytes, links en rechts (mono: twee keer hetzelfde) |

Een meterwaarde is 0 voor stilte, anders `round((dB + 60) / 66 * 254) + 1`, begrensd op
1..255 (dus -60 dB tot +6 dB). Lezen en schrijven: `packMeters`/`readMeters` in
`remoteProto.ts`. Het apparaat tekent de meters zelf vloeiend (val 20 dB/s) tussen de frames.

### Van het apparaat naar de app

| `t` | Inhoud |
|---|---|
| `action` | `{ a: MixAction }`: precies de handelingen van het losse Mix-venster (`db`, `pan`, `mute`, `solo`, `arm`, `monitor`, `touch`, `cmd`, `menu`, `pick`, `send`, `fxSet`, ...) |
| `locate` | `{ bar }`: de cursor (en tijdens afspelen de playhead) naar deze maat |
| `hello` | vraag de hele stand opnieuw |

Transport gaat als `cmd`: `{ kind: "cmd", cmd: "play" | "stop" | "record" | "loop" | "click" | "toStart" | ... }`,
dezelfde commando's als de sneltoetsen. Een fader slepen: `touch` start, `db` per stap,
`touch` end (dan schrijft automation mee zoals met de muis).

De server zet er de afzender bij en geeft het aan de app als event `remote://msg`:
`{ from: "<apparaat-id>", msg: <het bericht> }`. Wat de app ermee doet staat in
`RemoteHost.tsx`; daar komen ook nieuwe soorten bij (tablet: regions, inserts).

## Commando's van de app-schil

| Commando | Wat |
|---|---|
| `remote_get` | `{ enabled, running, port, urls, error?, pairing?: { code, until, qr }, devices }` |
| `remote_set(enabled)` | aan of uit (onthouden in `remote.json`); start of stopt de server |
| `remote_pair(open)` | koppelen openen (nieuwe code, 10 min) of dicht |
| `remote_revoke(id)` | apparaat intrekken |
| `remote_send(text, to?)` | JSON naar alle apparaten of één |
| `remote_send_bin` | ruwe bytes (het meterframe) naar alle apparaten |

`devices`: `{ id, name, created, seen, online }[]`. Event `remote://devices` zegt dat de lijst
veranderde (koppelen, verbinden, intrekken).

## Wat de telefoon doet

Tabs onderaan: Transport (plek groot, tempo en maatsoort, naar het begin, play/stop, opnemen,
lus, klik, aftellen), Mixer (per strook M, S, ●, I, pan, fader met meters; slepen verschuift vanaf
waar de kap stond, dubbeltik terug op 0), Markers (de delen van het stuk, tik springt), Keys (eigen
knoppen uit `COMMANDS`, potlood kiest; per apparaat in `ohmydaw-remote-keys`) en Record (één grote
knop, klok sinds de opname begon, de scherpe sporen met hun meters).

Meters en plek lopen buiten React (requestAnimationFrame); tijdens afspelen schat de pagina de plek
door tussen twee frames. Een telefoon die op slot ging verbindt bij terugkomen meteen opnieuw.

## Ontwikkelen en testen zonder app

`cargo run -p ohmydaw-remote --example serve -- <map met .studio-out> <poort> <hostsleutel>`
start dezelfde server los. De studio speelt dan de app via een WebSocket op `/host?key=<sleutel>`
(alleen in deze stand), aangezet met `localStorage["ohmydaw-dev-remote"] = "127.0.0.1:<poort>|<sleutel>"`.
Daar komt `{ from, msg }` binnen en gaan `state`/`tx`/meters heen, precies zoals via Tauri.
De telefoonpagina op de dev-server: `http://localhost:4027/remote/?ws=127.0.0.1:<poort>`.
Alleen in deze stand: `POST /host/pair?key=` (koppelen openen, geeft `{ code, until }`),
`GET /host/devices?key=` (de lijst) en `POST /host/revoke?key=&id=` (intrekken). Daar mag ook een
andere origin bij (`Access-Control-Allow-Origin: *` op `/pair`, geen Origin-controle op `/ws`), omdat
de pagina dan op de dev-server staat. In de app gelden die uitzonderingen niet.

In `pnpm desktop` (devUrl) zitten de bestanden niet in de app; de telefoonpagina komt dan niet uit de
server. Gebruik daarvoor de dev-server met `?ws=`.

Test: `.qa-out/site/remote.mjs` (twee telefoons van 390x844, koppelen, intrekken, verkeerd
token, transport en fader in de studio, lopende meters).

## Tablet

De tablet-pagina `/studio/tablet/` (Edit en mixer) is een extra venster van de app over deze WebSocket:
berichten `{ t: "link", e: "win" | "mix" | "peaks", ... }`. Alles in `docs/tablet.md`.
