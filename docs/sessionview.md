# Session View

Stand: 4-12-2026. Coördinator (namens Jasper): "Session View zoals Ableton: clips en scènes die op de maat starten, naast
de tijdlijn. Met opnemen naar de tijdlijn (arrangement record). Het raakt de motor, dus houd verify:parity gelijk."

## Hoe anderen het doen

| | Hoe |
|---|---|
| **Ableton Live** | Session View: sporen als kolommen, scènes als rijen, elk vak een clip die op de maat start en in een lus speelt; een scène start een hele rij. Per spoor speelt hoogstens één clip; een sessieclip gaat voor de tijdlijn van dat spoor tot "Back to Arrangement". Arrangement Record schrijft wat je start naar de tijdlijn. |
| **Bitwig** | Clip Launcher naast of boven de tijdlijn, zelfde idee, plus "launch modes" en per clip een volgende actie. |
| **Logic** | Live Loops (sinds 10.5): cellen in een raster, scènes, opnemen naar de tijdlijn. |
| **Studio One** | sinds 6.5 een Clip Launcher. |

## Wat wij bouwen (eerste versie, gebouwd in app 0.149.0, Session View)

- **Venster Session** (View, Mod+Alt+J; zwevend, groot te trekken): de sporen als kolommen, scènes als rijen. Een vak met
  een clip toont zijn naam in de kleur van het spoor.
- **Clips in de sessie zetten**: rechtsklik op een region of MIDI-blok > "Send to session": het stuk komt in het eerste
  lege vak van zijn spoor, met als lengte de hele maten waar het in past (een lus). + Scene maakt een lege rij.
- **Starten op de maat**: klik op een vak start die clip op de volgende maat (in een lus tot iets anders start); ▶ op een
  rij start de scène (een leeg vak stopt dat spoor); ■ onder een kolom stopt dat spoor op de volgende maat; Stop all.
  Staat de motor stil, dan begint het afspelen op de cursor (afgerond op de maat) en start de clip meteen.
- Een spoor met een sessieclip (of gestopt in de sessie) speelt vanaf dat moment niet meer zijn tijdlijn, zoals in
  Ableton; **Back to arrangement** zet alle sporen terug op hun tijdlijn (vanaf de volgende maat).
- **Arrangement record** (● in het venster): wat je start wordt bij Stop als regions en MIDI-blokken op de tijdlijn
  gezet, op de maten waar ze klonken; één undo-stap.

## Hoe: één rekensom, dus motor en export gelijk

`bakeLaunches(song, launches, until)` (`src/lib/sessionView.ts`, zonder React, nagerekend in
`scripts/verify-sessionview.ts`) maakt van de starts (spoor, scène of stop, maat) gewone tijdlijn-inhoud: vanaf elke start
wordt de tijdlijn van dat spoor leeggemaakt tot de volgende start, en de clip er herhaald in gelegd (de laatste ingekort).

- Tijdens het afspelen gaat `bakeLaunches(data, starts, ver vooruit)` naar `buildSpec`: de motor speelt gewoon een
  tijdlijn, er komt niets bij in de motor. Een start ligt altijd op een volgende maat, dus wat al klinkt verandert niet;
  de nieuwe tijdlijn gaat meteen naar de motor (`setEngineArrangement`), ruim voor die maat.
- Arrangement record legt precies dezelfde rekensom vast in het project. Export rekent dus wat je hoorde.
- `verify:parity` variant `session`: een proefproject met starts en een stop, door de export en door de motor.

Alleen in de app (de motor); in de browser een melding. Nog niet: clips direct in een vak opnemen, follow actions,
launch modes (gate, trigger), per clip eigen kwantisatie, drumblokken als sessieclip.
