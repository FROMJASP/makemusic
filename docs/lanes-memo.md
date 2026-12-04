# Banen in het Edit-venster memoïseren (plan, 4-12-2026)

## Waarom

Gemeten met `.qa-out/site/heavyregions.mjs` (150 sporen, 9000 regions, productiebuild):

| Handeling | Zwaarste beeld |
|---|---|
| Spoor selecteren | 117 ms (was 416 ms voor de sends-reparatie van 0.140.0) |
| Zoomen | 67 ms |
| Scrollen | 16,7 ms |
| Afspelen | 16,7 ms (eerste beeld 183 ms) |

Wat bij selecteren overblijft is dat `EditWindow` bij elke wijziging alle 150 banen opnieuw rendert:
de banen staan in één inline blok (`editRows.map(...)`, ongeveer 780 regels) dat via closures bij
ongeveer honderd handlers en stukken state komt. Elke render maakt nieuwe functies, dus geen enkele
baan kan overslaan.

## Waarom niet even snel

- **Het vorige element hergebruiken** als de handtekening van een baan gelijk is (React slaat een gelijk
  element over): dan blijven de oude closures aan de handlers hangen, en een klik werkt op verouderde data
  (`data`, `sel`, `cursor`). Alleen veilig als elke handler via een ref de nieuwste stand leest.
- **Het blok naar een component verhuizen** kan alleen als niemand anders in `EditWindow.tsx` werkt: het
  raakt honderden regels, en een samenvoeging met lopend werk gaat dan mis (zo ging 334e2ee verloren in 4fba341).

## Plan (één sessie, als EditWindow rustig is)

1. Meet vooraf met `heavyregions.mjs` op een statische build (`pnpm build:studio`, `scripts/serve-studio.mjs`).
2. Eén object `laneApi` met alle handlers die een baan gebruikt, gemaakt met `useRef` en elke render
   bijgewerkt (`laneApi.current.onDown = ...`); de baan roept `api.current.x(...)` aan. Zo zijn de handlers
   stabiel en lezen ze toch de nieuwste stand.
3. `TrackLane.tsx`: `memo` component met alleen waarden als props: het spoor (`tr`), zijn regions,
   blokken, comps en takes, hoogte, kleur, `selected`, `chosen`, de stukken van dit spoor in `multi`,
   `selClip` als hij op dit spoor ligt, `barW`, `width`, raster, bewerkstand, automationbanen van dit spoor,
   sleep- en dropstand alleen als ze dit spoor raken. Alles wat voor alle banen gelijk is (zoom, raster)
   mag mee: dan rendert alles bij zoomen, maar niet bij selecteren.
4. In `EditWindow` alleen de aanroep: `<TrackLane key={tr.id} api={laneApi} ... />`.
5. Controle: de hele `pnpm test:e2e` (commands.mjs raakt elke handeling) en `sweep.mjs` in Chromium en
   WebKit, plus de bestaande tests van regions, drumblokken, MIDI en automation in `.qa-out/site`.
   Meet daarna opnieuw; doel: selecteren onder 30 ms bij 150 sporen.
