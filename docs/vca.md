# VCA-faders

Stap 2 van de lijst na `docs/gaten.md` (4-12-2026, app 0.192.0). Een VCA is een fader die het volume van zijn leden
stuurt zonder dat het geluid erdoorheen gaat, zoals in Pro Tools, Cubase en Logic. Geen bus: de leden spelen waar ze al
speelden (master, groep of cue-mix), met hun eigen inserts, sends en pan.

## Wat je ziet

- **Maken**: sporen kiezen en Mod+Alt+V (commando `vcaTracks`, TEMPLATE_REV 28), of + New track > VCA, of rechtsklik op
  een spoorkop > VCA > New VCA with this track. In hetzelfde menu kies je een bestaande VCA of No VCA (voor alle gekozen
  sporen).
- **Kop**: label VCA, naam, S, M en de fader; geen fase, pan, inserts, ingang of opnemen. Rechtsklik > Show automation
  geeft een volumelijn.
- **Mixer**: een strook met fader, S en M, als uitgang "VCA"; geen meter, pan, inserts of sends.
- Een spoor kan tegelijk in een groep of map zitten en in een VCA (`TrackSpec.vca` staat los van `group`).

## Hoe het rekent (`src/lib/vca.ts`)

- `withVcas(song)` vouwt elke VCA in zijn leden voordat motor en export rekenen: het draait in `withModulators`
  (modulators.ts), dat `buildSpec`, `render` en `renderStem` al gebruikten. De motor kent dus niets nieuws en de VCA zelf
  is een stil spoor zonder regions (`playedAs` "vca").
- Het volume van een lid is zijn eigen volume plus dat van de VCA, in dB. Zonder lijnen alleen de faders opgeteld. Met
  een lijn op een van beide: `sumLanes` maakt één lijn met een punt op elke plek waar een van beide een punt heeft (twee
  bij een sprong). Beide lijnen zijn recht in dB tussen hun punten (de motor per monster, de export met
  `exponentialRampToValueAtTime`), dus de som ook: de punten zijn exact, ook met tempowisselingen, want beide gaan door
  dezelfde kaart naar seconden. Waar de som de grenzen van de fader kruist (-100 en +12 dB) komt een punt op de kruising,
  zodat begrenzen per punt hetzelfde is als per monster.
- Automation van de VCA werkt zoals bij elk spoor (Read, Touch, Latch, Write, Trim, Off); een modulator op het volume van
  een lid komt bovenop het geheel.
- Dempen en solo: `withFolders` (folders.ts) en `audibleOf` (sends.ts) geven demp en solo van de VCA aan zijn leden, zoals
  bij een map. Solo op een VCA laat ook de groep van een lid klinken.
- Geen send of sleutel van of naar een VCA (`isSilentBox`); DAWproject slaat hem over.

## Testen

- `scripts/verify-vca.ts` (in `verify:theory`): `laneAt`, `sumLanes` (getallen, lijnen, kruising, sprong), het vouwen,
  demp en solo, sends, de spec van de motor; met de hand uitgerekend.
- `verify:parity` variant `vca` (een VCA met een lijn met sprong over een spoor met en een zonder eigen lijn): -95,6 dB.
- `.qa-out/site/vca.mjs` (nagebootste app, `DEVLOG=1` maakt `public/devlog/vca.jpg`).

## Nog niet

- Een VCA in een VCA.
- De fader van een lid laten meebewegen (Cubase "VCA fader moves"); nu blijft hij staan en telt de VCA erbij op.
