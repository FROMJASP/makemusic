# makemusic

Leer muziek begrijpen door het te maken. Elke challenge is een set beperkingen
(toonsoort, verplichte trappen, triads met omkeringen, een modulatie); je maakt
er zoveel liedjes onder als je wil. Niets wordt beoordeeld — de app checkt alleen
of je aan de beperkingen voldoet, en laat live zien wat je akkoorden functioneel
doen.

## Lokaal

```bash
pnpm install
cp .env.example .env.local   # DATABASE_URL naar je eigen Postgres
pnpm db:push
pnpm dev                     # http://localhost:4027
```

## Omgevingen

| Waar | URL | Bron |
|---|---|---|
| Mac Mini (lokaal, HMR) | https://mini.makemusic.iam-studios.com | werkkopie, `:4027`, launchd `com.iamstudios.makemusic-dev` |
| Dev (Coolify, iam-main) | https://dev.makemusic.iam-studios.com | branch `dev` |
| Prod (Coolify, iam-main) | https://makemusic.iam-studios.com | branch `main` |

Coolify deployt **niet** automatisch bij een push — trigger 'm expliciet.

## Opbouw

| Pad | Wat |
|---|---|
| `src/lib/theory.ts` | Pitch classes, akkoord-parser, toonsoorten, trapanalyse, transponeren |
| `src/lib/fretboard.ts` | Triad-grepen op de hals per omkering en snarenset |
| `src/lib/constraints.ts` | Constraint-types + checker (de opdracht *is* de lesstof) |
| `src/content/challenges.ts` | De ladder met challenges |
| `src/components/SongEditor.tsx` | De studio: akkoordraster, triad-partij, live checks |

## Nog te doen

- Arena: ear-challenges met YouTube-fragmenten (progressie/toonsoort herkennen)
- Audio-opname per song
- Afspelen van het akkoordraster
