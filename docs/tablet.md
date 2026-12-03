# OhMyDAW op de tablet en met aanraken

Twee dingen (4-12-2026):

1. **Aanraken in het Edit-venster**: op een touchscreen-laptop, een Windows-tablet of de
   tablet-pagina. Muis, pen en trackpad merken er niets van.
2. **De tablet-pagina** `/studio/tablet/`: het Edit-venster en de mixer van het project dat in
   de app open staat, op een iPad of Android-tablet in de browser, via Remote
   (`docs/remote.md`). Geen app uit een winkel.

## Aanraken (`src/components/studio/useTouch.ts`)

Pointer-events zijn voor muis en vinger gelijk, dus één vinger doet al wat de muis doet:
tikken selecteert, slepen verplaatst een region (onderste helft), selecteert tijd (bovenste
helft of een lege plek), randen en fades zoals de Smart Tool. De hook doet alleen wat een muis
niet heeft, en alleen voor `pointerType === "touch"`:

| Gebaar | Wat |
|---|---|
| Twee vingers knijpen | zoomen rond het punt tussen de vingers (de maat daar blijft onder je vingers) |
| Twee vingers schuiven | scrollen, horizontaal en verticaal tegelijk |
| Lang drukken (500 ms, hooguit 10 px bewegen) | het menu van wat eronder ligt (zoals rechtsklik); op een stuk zet hij eerst de cursor op de vinger, dus Split in het menu knipt daar |

Hoe:
- Listeners in de capture-fase op `.edit` (loslaten op `window`: een tik op een menu dat bij het
  indrukken verdwijnt liet anders een vinger achter).
- Landt de tweede vinger, dan sluiten we wat de eerste begon af met een eigen `pointerup` op
  zijn beginplek. Een begonnen sleep wordt dan een tik zonder verschuiving. Daarna gaan de
  events van beide vingers niet meer door.
- Lang drukken: een eigen `pointerup` (zelfde reden), `onLongPress`, en een beeld later een
  eigen `contextmenu`. Het menu van de browser zelf bij lang drukken houden we tegen.
- Knijpen zet `barW` direct, zonder het glijden van het scrollwiel (`pinch` in EditWindow), met
  de maat onder de vingers als anker (`zoomAnchor`).
- `.edit { touch-action: none }` (`touch.css`): de browser scrolt en zoomt daar niet zelf.

**Tablet-indeling**: `@media (pointer: coarse)` in `touch.css`. Grotere knoppen in de balk
(40 px), spoorkoppen, menuregels, insert-vakken en faders. Geen tweede indeling of workspace:
dezelfde onderdelen, alleen groter. Een nieuw onderdeel dat met de vinger te klein is: een regel
erbij in `touch.css`.

## De tablet-pagina

De tablet is een **extra venster van de app**, net als Window > New Edit window
(`docs/vensters.md`, `windowSync.ts`, `RemoteEdit.tsx`). Het hele project staat op de tablet.
Elke bewerking gaat als patch (`songPatch`) naar het hoofdvenster in de app; dat legt hem vast,
met undo, slaat op en stuurt de wijziging naar alle vensters. Zoom, scroll en weergave zijn van
de tablet zelf. De mixer, inserts, sends en de vensters van de eigen effecten werken daardoor
vanzelf; een plug-in van anderen opent zijn venster op de computer.

**Kanaal** (`src/lib/remoteLink.ts`): in plaats van Tauri-events of een BroadcastChannel gaan
de vensterberichten (`ohmydaw-win`, `ohmydaw-mix`) als `{ t: "link", e: "win" | "mix", m }` over
de WebSocket van Remote.
- Op de tablet zet `deviceLink` een `LinkTransport` (`setLinkTransport` in `mixLink.ts`), en
  `openLink` gebruikt die.
- In de app zet `hostBridge` (vanuit `RemoteHost.tsx`) wat een apparaat stuurt om in een gewoon
  event met afzender `dev:<id>`.
- Elk vensterbericht van de app gaat naar de apparaten die meedoen: wie in de laatste 5 s iets
  stuurde. Een extra venster pingt elke seconde.
- Het label van de tablet is `tab-<apparaat-id>` (`isDeviceWin`).

**Playhead en meters**: de tablet heeft geen motor. Het hoofdvenster stuurt `pos` (plek en
meters, 30 per seconde) zodra er een volger `tab-…` is, ook in de app (`windowSync.ts`).

**Geluid**: dat staat in de app. Op de tablet telt elke take als aanwezig (`audioElsewhere.ts`,
`takeIsHere`). Golfvormen vraagt de tablet aan de app:
- de vraag: `{ t: "link", e: "peaks", q: { req, take, from, to, n } }`;
- de app rekent `rangePeaks` en antwoordt alleen die tablet: `a: { req, lanes }`, per kanaal
  16 bits per waarde in base64 (tot -96 dB, genoeg voor de dB-weergave).

Voorluisteren op de tablet zelf kan niet.

**Koppelen**: hetzelfde token als de telefoon (`ohmydaw-remote-token`).
- Zonder token stuurt `/studio/tablet/` naar `/remote/?next=tablet`; na het koppelen komt hij
  terug.
- De telefoonpagina heeft op een breed scherm (vanaf 900 px) een knop Edit naar de tablet-pagina.
- Een tablet en telefoons kunnen tegelijk verbonden zijn.

**Pagina** (`src/components/studio/Tablet.tsx`):
- Verbindt, wacht op `ok` (apparaat-id) en `state.song` (welk project), zet `?song=&win=` in het
  adres en tekent `RemoteEdit`.
- Sluit de app het project (`close`), dan wacht de pagina op het volgende.
- Verbinding weg: opnieuw na 1,5 s.

**Grootte**: een `full` (het hele project met takes) gaat in één bericht; van de app naar een
apparaat is er geen grens, andersom 4 MB (`remote/src/ws.rs`).

## Testen

- `node .qa-out/site/touch.mjs`: tablet van 1180x820 met touch (CDP `Input.dispatchTouchEvent`).
  Test knijpen, twee vingers scrollen, een region verplaatsen, lang drukken met Split op de
  vinger, en tijd selecteren.
- `node .qa-out/site/tablet.mjs`: de losse Remote-server, de studio als app, een tablet en een
  telefoon tegelijk. Test kijken, verplaatsen en knippen met de vinger, undo in de app, mute,
  een EQ met zijn venster, de lopende playhead, koppelen vanaf een nieuwe tablet en de knop Edit.

## Later

- **Clip-weergave op de tablet** (clips en scènes aftrappen met je vingers, zoals Session View):
  pas als die weergave er in de studio is (staat onder Ideeën in `docs/werkverdeling.md`). Dan
  komt hij vanzelf op de tablet, want de tablet is hetzelfde venster. Wel nodig: grote vakken
  bij `pointer: coarse` en meer vingers tegelijk (elke vinger een eigen clip; `useTouch` laat
  dan alleen het Edit-venster zijn twee-vingergebaren houden).
- Voorluisteren van een clip op de tablet (geluid van de app streamen).
- Fades en randen op de vinger: grotere grijpvlakken bij `pointer: coarse` in `RegionClip`.
