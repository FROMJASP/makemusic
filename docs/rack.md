# Rack, chains en ontbrekende plug-ins

Jasper, 5-12-2026: "Het mooiste zal zijn als je meerdere plugins op een track hebt staan dat je ze dan in
een horizontaal of verticaal scherm kan zien, maar het liefst dus echt geopend zonder performance/loss/cost
en dat je direct de knoppen kan tweaken, ook rekening houdend met dat plugins allerlei verschillende soorten
formaten kunnen hebben. Hierin lijkt me ook handig als je kan a/b doen. En hier moet je ook chains kunnen
maken, veranderen, instellen etc. Hou ook rekening dat chains bestandjes moeten zijn als dit op veilige
manier kan, zodat mensen hun chains met elkaar kunnen delen. Hou er ook rekening mee dat chains plugins
kunnen bevatten die iemand misschien niet op zn computer heeft; hier moet op een nette manier mee om worden
gegaan." Ook: de manier waarop je de mixer en plug-ins opent is instelbaar per workspace.

Drie stukken, in deze volgorde: het **rack** (alle inserts van een spoor tegelijk open), **chains als
bestand** (`.omdchain`, te delen) en **ontbrekende plug-ins** (netjes in de keten laten staan).

## Hoe anderen het doen

| DAW | Hoe | Wat we overnemen |
|---|---|---|
| **Bitwig** | Device chain onderin het venster: elk device een paneel naast elkaar, horizontaal scrollen, inklappen per device. Plug-ins van anderen staan er als smal paneel met hun parameters (remote controls) en een knop die hun eigen venster opent; dat venster zweeft los. Volgt het gekozen spoor. | Onderste paneel dat de selectie volgt, smalle kolommen, het eigen venster op een knop. |
| **Ableton Live** | Device View onderin, zelfde idee: Audio Effect Racks, devices naast elkaar, A/B per device (12.3). Plug-ins van anderen tonen hun parameters als schuiven ("Configure"), het eigen venster zweeft; met "Auto-Hide Plug-In Windows" zie je alleen die van het gekozen spoor. | A/B per kolom, alleen de vensters van het gekozen spoor. |
| **Studio One** | Channel Editor: alle inserts van een kanaal in één venster, macro's bovenaan; Multi Instrument en FX Chains als bestand (`.multipreset`) met splitter. Plug-ins in eigen vensters, "Pin" houdt er een vast. | De keten als één bestand dat je deelt, met vervangers als iets ontbreekt. |
| **Logic Pro** | Elk plug-invenster los; de "Link"-knop laat één venster het gekozen spoor of de gekozen insert volgen. Channel strip settings (`.cst`) bewaren de hele strook. | De link-gedachte: het rack volgt het gekozen spoor. Strook-presets hebben we al. |
| **REAPER** | FX chain-venster: links de lijst (slepen, bypass, toevoegen), rechts het venster van de gekozen plug-in ingebed. Chains als `.RfxChain` (tekst). Ontbrekende plug-in: rood in de lijst, de toestand blijft, het geluid gaat erlangs. | Lijst plus ingebed venster per plug-in, chains als tekstbestand, rood/grijs vak bij ontbreken. |

Niemand toont alle vensters van plug-ins van anderen echt naast elkaar in één gekoppeld rack. Dat is de
kans voor ons (het "zoals je wilt"-idee).

## Wat er technisch kan

Plug-ins van anderen draaien in een eigen hostproces (`plugins/src/host.rs`) met hun eigen vensters
(winit, CLAP `gui`, VST3 `IPlugView`, AU Cocoa-view). Een venster uit een ander proces hangt niet zomaar
in de webview van Tauri. De keuzes:

1. **De vensters van de host naast elkaar schikken en koppelen als één rack.** De host kent alle vensters
   van een keten (de plug-ins van één spoor zitten in één host: `chain_host` in `engine/src/fx/mod.rs`).
   Hij zet ze naast of onder elkaar, ieder op zijn eigen formaat, aan elkaar vast: één venster slepen
   neemt de rest mee, een venster dat groter wordt schuift de rest op. Werkt op Mac, Windows en Linux
   (X11) met gewone vensterposities, zonder iets nieuws van de plug-ins te vragen.
2. **Een eigen rack-venster in de host met de editors als kinderen.** CLAP (`set_parent`), VST3
   (`attached` op een parent) en AU (een NSView in onze view) mogen in elk parent-venster. Eén
   rack-venster met een scrollvlak en de editors erin is mooier (echt scrollen), maar vraagt per systeem
   eigen code (NSScrollView, Win32-kinderen, X11-reparent), en sommige plug-ins (zwevende CLAP-gui's)
   kunnen er niet in.
3. **Inbedden in de webview.** Kan niet: een ander proces, en ook in hetzelfde proces tekent WKWebView
   niet onder native views.

**Keuze: 1 nu, 2 later.** Optie 1 werkt meteen met elk formaat en elke plug-in (ook zwevende CLAP-gui's
schikken mee), en kost niets extra: dezelfde vensters die er al zijn. Past de rij niet op het scherm, dan
gaat hij door op een volgende rij (horizontaal) of kolom (verticaal). Optie 2 blijft een vervolgstap
voor Mac (scrollen in één venster) als blijkt dat 1 te los voelt.

**Wat kost een open venster?** Gemeten met `cargo run -p ohmydaw-plugins --example rack` (Surge XT
Effects als CLAP, VST3 en AU, de AU's van Apple), CPU van het hostproces over 5 s met `ps`:

| Situatie (Mac mini, 5-12-2026) | CPU host |
|---|---|
| vijf plug-ins geladen, geen venster open | 0,8% van één kern |
| één venster open (Surge XT Effects CLAP of VST3) | 1,8% |
| één venster open (AUBandpass, AUDelay, AUDistortion) | 1,3 tot 1,5% |
| alle vijf tegelijk open als rack | 2,0% |
| weer dicht | 0,8% |

Een editor die open staat tekent zichzelf (timers, vaak 30 tot 60 keer per seconde), ook als hij achter
een ander venster ligt; bij deze plug-ins is dat weinig (een half tot een procent per venster, en bij
meer vensters tegelijk minder per venster omdat de host één lus heeft). Zware grafische plug-ins
(analyzers met spectrum, amp-sims met 3D) kosten meer. Daarom: het rack opent de vensters van één spoor, niet van alle sporen; wisselen
van spoor sluit die van het vorige (Ableton: "Auto-Hide"). Het geluid kost niets extra: een plug-in rekent
toch al, open of dicht.

**Onze eigen effecten** (FxWindow, EqEditor, HwPanel) zijn React en kunnen wel echt naast elkaar: een
kolom per effect in een paneel onderin het Edit-venster, zoals Bitwig en Ableton.

## Het rack

- Eén paneel onderin het Edit-venster (zoals de piano roll), los te maken als zwevend venster. Het toont
  de keten van het gekozen spoor (of de master) en **volgt de selectie**: klik een spoor of strook en je
  ziet zijn keten.
- Elke insert is een kolom: kop met naam, A/B, bypass, × en een greep om te slepen (volgorde). Onze
  effecten tonen hun knoppen in de kolom zelf (dezelfde `FxBody` als het losse venster). Een plug-in van
  anderen toont zijn naam, formaat, status, en een knop "Window" (later ook zijn parameters als schuiven,
  uit `pluginParams.ts`).
- Een + aan het eind voegt een effect of plug-in toe (zelfde menu als een leeg insertvak).
- Horizontaal of vertikaal (knop in de kop), met scrollen als het niet past.
- **Plug-ins van anderen** openen tegelijk als **gekoppeld rack** in de host (keuze 1 hierboven), in
  dezelfde richting, de instrument-plug-in van het spoor voorop. Ander spoor of het rack dicht: die vensters
  gaan dicht en hun toestand gaat het project in (undo). Na een crash zet de host het rack terug.
- Commando `rack` (Chain, OhMyDAW Mod+Alt+C) opent of sluit het rack van het gekozen spoor; ook in het
  insertmenu (regel "Chain") en het View-menu. Gebouwd: `RackPanel.tsx`, `rack.css`, `src/lib/rack.ts`,
  `usePluginRack.ts`, in de host `plugins/src/rack.rs` en `Command::Rack`, commando `engine_plugin_rack`.

### Per workspace instelbaar

`Layout.opens` (hoort bij de indeling, dus bij de workspace en het account):

- `insert`: wat een klik op een insert doet. `"window"` (los venster, zoals nu), `"rack"` (het rack van
  dat spoor, met die insert in beeld).
- `mixer`: hoe de Mix opent. `"view"` (wisselen in hetzelfde venster, zoals nu) of `"window"` (een eigen
  Mix-venster, New Mix window).

Te kiezen in het View-menu (regels "Insert opens the chain" en "Mix in its own window", ook in het
macOS-menu), en in Customize layout zodra die sessie dat venster heeft. In het insertmenu opent "Open"
altijd het eigen venster.

## Chains als bestand (`.omdchain`)

Een chain is de keten van een spoor, los van het project, om te bewaren, te laden en te delen.

```json
{
  "format": "ohmydaw-chain",
  "v": 1,
  "name": "Lead vocal",
  "kind": "audio" | "instrument",
  "inserts": [ { "type": "eq", "bypass": false, "params": {...}, "ab": {...}, "sidechain": { "fromName": "Kick", "pre": false } },
               { "type": "plugin", "plugin": { "format": "vst3", "id": "...", "name": "Pro-Q 3", "vendor": "FabFilter", "version": "3.2" }, "state": "<base64>" } ],
  "midiFx": [ ... ]
}
```

- **Veilig**: alleen JSON, vaste velden, getallen begrensd, tekst kort en zonder stuurtekens. Nooit een
  pad (het pad van een plug-in wordt op deze computer opgezocht met format en id), nooit code, geen HTML.
  Hoogstens 8 MB per bestand (toestand van plug-ins kan groot zijn), 32 inserts. Eén schoonmaakfunctie
  zonder React (`src/lib/chainClean.ts`), ook voor de server als chains later gedeeld worden (zoals
  workspaces in `docs/workspace-share.md`).
- Sidechain op naam: bij laden zoekt hij een spoor met die naam, anders vervalt de sidechain.
- Opslaan, laden (vervangen of toevoegen): in het rack (knop Chain) en het insertmenu. Slepen uit de
  Browser (plek "Chains") op een spoor of strook voegt toe. Importeren en exporteren als `.omdchain`.
- Opslag: per computer (`ohmydaw-chains`) en met een account in `users.prefs.chains`, met hetzelfde
  samenvoegen en weggooien als de strook-presets (`mergePresets`).

### Gebouwd (stap 3)

- `src/lib/chainClean.ts`: `cleanChain` (vaste velden, effectsoorten uit `EFFECTS`, getallen begrensd, `plain` haalt
  stuurtekens, richtingstekens en `<>` weg, toestand alleen geldige base64 tot 6 MB, profiel alleen 513 getallen, MIDI-effecten
  alleen bij `kind: "instrument"`), `chainFrom` (geen pad, geen ARA-archief, sidechain als `fromName`), `applyChain`
  (vervangen of erbij, nieuwe id's, pad via `resolve`, anders leeg pad = ontbrekend; bij vervangen gaat automation van
  oude inserts weg), `readChainFile`/`writeChainFile`, `missingIn`, `cleanChains` (lijst, 2 MB per chain, 100 stuks).
- Opslag: `PresetSync.chains` naast de strook-presets (`ohmydaw-chains`, `users.prefs.presets` via `/api/prefs`, zelfde
  `mergePresets` en weggegooide lijst); de server hoefde niet te veranderen.
- Scherm: `chainActions.ts` (`chainItems`, `loadChain`, `importChainFile`, `resolvePlugin` op formaat en id): knop Chain in
  het rack en onderaan het menu van een leeg insertvak: Save chain…, Export .omdchain…, Import .omdchain (Replace/Add),
  MY CHAINS met per chain Replace, Add, Rename, Delete (rode vraag). Een geïmporteerde chain komt ook in je lijst.
  Browser: plek Chains (`deviceRows("chains")`, `BrowserDevice` `{ kind: "chain" }`): slepen op een spoor of strook, of
  Enter, zet hem achter de inserts. Melding na laden met de plug-ins die hier ontbreken.
- Testen: `scripts/verify-chains.ts` (ook kwaad bedoelde bestanden), `tests/e2e/chains.mjs`.

## Ontbrekende plug-ins

- Een insert met een plug-in die hier niet is, blijft staan: grijs vak met naam en formaat ("Missing:
  FabFilter Pro-Q 3 (VST3)"). De toestand blijft bewaard, het geluid gaat erlangs (de motor slaat een
  plug-in die niet laadt al over).
- Opzoeken gebeurt op deze computer: eerst het bewaarde pad, anders dezelfde plug-in (format en id) uit
  de lijst van het scannen (`resolvePlugin`), zodat een project van een andere computer (ander pad) gewoon
  werkt. Na een scan werkt het vanzelf weer.
- Eén melding bij het openen met de lijst ("2 plug-ins missing: ..."), weg te klikken.
- Vervanger: in het menu van het grijze vak dezelfde plug-in in een ander formaat (de toestand gaat dan
  niet mee), een plug-in uit dezelfde soort (EQ voor een EQ, op naam en features), of ons eigen effect
  van die soort (`ownFor`: EQ, compressor, reverb, delay, limiter, de-esser, gate, chorus ...). Undo
  zet de oorspronkelijke insert terug.

## Stappen

1. Dit plan.
2. Rack: paneel, kolommen, slepen, A/B, bypass, toevoegen; gekoppeld rack in de host; `Layout.opens`.
3. Chains: bestand, schoonmaak, opslag, laden, Browser.
4. Ontbrekende plug-ins: opzoeken, grijs vak, melding, vervanger.

### Gebouwd (stap 4)

- `src/lib/missingPlugins.ts`: `setKnownPlugins` (de lijst van het scannen, gezet door het Edit-venster; zonder lijst
  verandert er niets), `localPath` (zelfde formaat en id, ander pad mag), `isMissing`, `missingLabel`, `guessKind` (soort uit
  de naam of de features) en `replacements` (zelfde plug-in in een ander formaat, hooguit zes van dezelfde soort zonder
  instrumenten, ons eigen effect).
- Motor en export: `insertSpecs` in nativeSpec.ts slaat een ontbrekende plug-in over (geluid erlangs) en geeft een
  aanwezige het pad van deze computer; ook het instrument krijgt het lokale pad. Zonder lijst (browser, `verify:parity`)
  precies als vroeger. `pluginPlan` kent het lokale pad, dus na een scan laadt de motor hem vanzelf.
- Scherm: grijs gestreept vak (`.slot.fx.on.missing`) in de Mix en de spoorkop, kolom `missing` in het rack met
  "Missing: Naam (FORMAAT)", het eigen venster zegt "Not on this computer". Eén melding per project met de lijst; dan één
  keer opnieuw scannen (misschien net geïnstalleerd). Het insertmenu heeft REPLACE WITH; Undo zet de oude terug met zijn
  toestand.
- Testen: `scripts/verify-missing.ts` (ook dat de motor hem overslaat en na een scan terugkrijgt), `tests/e2e/missingplug.mjs`.
