# Punch in/out

Stap 1 van de lijst uit `docs/gaten.md` (4-12-2026, app 0.182.0). Opnemen tussen twee vaste punten terwijl het afspelen
eerder begint en later ophoudt, zoals in Pro Tools, Logic en Cubase. Alleen met de motor: de browserstudio krijgt geen
nieuwe geluidsfuncties.

## Wat je ziet

- **Punch-balk**: een smalle rode strook onderin de bovenste tijdliniaal (`PunchBar.tsx`, `.punchbar`), naast de lusbalk.
  Midden slepen verschuift, een rand slepen maakt hem langer of korter (op het raster, de vrije toets uit `mouseHolds` los),
  klik zet auto punch aan of uit, rechtsklik geeft het menu, Esc breekt het slepen af. Tijdens opnemen staat hij vast.
- **Opnamemenu** (rechtsklik op opnemen): Auto punch, Quick punch, Punch range from selection, Remove punch range, en
  Post-roll (uit, 1, 2, 3, 5 s). Pre-roll staat al in het menu van Count In.
- **Commando's** (`autoPunch`, `quickPunch`, `punchFromSel`, TEMPLATE_REV 24): OhMyDAW Mod+Alt+U, Mod+Shift+Space en
  Mod+Alt+Shift+U; Pro Tools Mod+Shift+Space (quick punch); Cubase I (auto punch). Ook in het Edit-menu van macOS.
  Auto punch zonder bereik neemt de selectie (of de lus) als bereik; zonder selectie een melding.

## Hoe het rekent (`src/lib/punch.ts`)

- **Auto punch**: `punchRun` geeft `begin` (het punch-in-punt min de pre-roll, niet voor maat 0), het bereik en `stopAt`
  (het punch-out-punt plus de post-roll, niet na het eind van het stuk). De motor speelt van `begin` tot `stopAt` en neemt
  de hele doorloop op. De scherpe sporen spelen in het bereik niet mee (`clearRegionsIn` op die sporen in de spec): wat je
  vervangt hoor je niet terwijl je opneemt; ervoor en erna wel.
- **Monster-exact**: `punchSegment(A, B, S, frames, sr, handle?)`. `A` en `B` zijn de tijdbalkmonsters van het bereik, `S` het
  `startFrame` van de opname (bestandsmonster k hoort bij tijdbalkmonster S + k). De take is het bestand (of met `handle` hooguit
  zoveel seconden voor en na), de region begint op `A - S` in het bestand en is `B - A` monsters lang (of tot waar de opname
  kwam). Offset en lengte gaan exact naar `placeFresh` (`exact`), niet via `Take.offsetMs` (een integer-kolom).
  Begon de opname pas na het punch-in-punt, dan komt er stilte voor in de take, zoals bij `takeSegments`.
- **Quick punch**: met de stand aan neemt de motor bij Play al op voor de scherpe audiosporen (`startQuickPunch`). Opnemen
  aan en uit tijdens het spelen zet alleen de punten (`toggleQuickPunch`, het monster dat je nu hoort); stoppen sluit een
  open stuk (`quickPairs`). Elk stuk wordt een take met 2 s ervoor en erna (`QUICK_HANDLE_SEC`), de region op het stuk.
  Een tik korter dan 50 ms (`MIN_PUNCH_SEC`) telt niet.
- **Quick punch in een lus** (app 0.190.0): elk punt is een uitgerold monster (`unwrapNear`: de plek plus de rondes die de
  motor al speelde, `engineStatus().laps`), dus monster in het bestand = uitgerold min `startFrame`. `quickPieces` knipt
  een stuk op elke lusgrens; elk deel komt op zijn plek in de lus (`at`), een latere ronde over een eerdere heen.
- **Auto input monitoring** (app 0.190.0, Record-menu, `StudioState.autoInput`): een scherp audiospoor zonder I luistert
  mee met `MonitorSpec.auto`. De motor beslist per ingangsbuffer (`gate_open` in monitor.rs): open bij stilstand, en
  tijdens het opnemen alleen binnen het punch-venster `[from, to)` in tijdbalkmonsters (`engine_monitor_gate`); daarbuiten
  hoor je het afspelen. Open en dicht glijden over één buffer (`begin_buffer`), geen klik. Auto punch geeft het bereik,
  gewoon opnemen een venster zonder grenzen, quick punch begint dicht en elk punt zet het open of dicht. Een spoor met I
  hoort altijd de ingang.
- Bewaard in het project (`StudioState.punch`, `autoPunch`, `quickPunch`, `postRollSec`) en gedeeld tussen vensters
  (`SharedStudio`).

## Testen

- `scripts/verify-punch.ts` (in `verify:theory`): met de hand uitgeschreven monsters voor een opname die eerder, later of
  korter dan het bereik liep, handles, pre- en post-roll met de tempokaart, quick punch-paren.
- `.qa-out/site/punch.mjs` (nagebootste motor, `DEVLOG=1` maakt `public/devlog/punch.jpg` en `auto-input.jpg`): balk uit de
  selectie, afspelen van maat 2 tot 3, de region precies op het bereik, quick punch met twee klikken, auto input (venster naar
  de motor), quick punch over een lusgrens (twee stukken).
- `cargo test -p ohmydaw-engine auto_input_volgt_het_punch_venster`.

