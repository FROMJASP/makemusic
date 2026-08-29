@AGENTS.md

# makemusic

Leer-app voor gitaar: je leert muziek begrijpen door zelf stukken te schrijven.
Nederlands en Engels, cozy game-uiterlijk (perkament, karakters, 3D).

## Meteen weten

- **Lokaal**: `~/Projects/makemusic`, branch `dev`, dev-server permanent op
  `:4027` via launchd `com.iamstudios.makemusic-dev`. Live op
  <https://mini.makemusic.iam-studios.com>. Niet `pnpm build` draaien in deze map
  tenzij je daarna de dev-server herstart; dat verstoort de Turbopack-cache.
- **Deploy**: `dev.makemusic.iam-studios.com` (branch `dev`) en
  `makemusic.iam-studios.com` (branch `main`), allebei Coolify op iam-main.
  Coolify deployt niet vanzelf bij een push. UUID's staan in de `coolify`-skill.
- **Push en deploy alleen op signaal van Jasper.** Lokaal committen mag altijd.
- **Nooit em-dashes** in welke output dan ook, ook niet in code-commentaar.

## Voor je muziektheorie aanraakt

Draai `pnpm verify:theory`. Dat vergelijkt de code met een met de hand
ingetypte waarheid: de hele hals, alle 24 toonsoorten met hun spelling en
voortekens, de CAGED-ketens, de open grepen, de triads en de trapanalyse.
Lees eerst `.claude/skills/muziektheorie/SKILL.md`. Belangrijkste regel: schrijf
de verwachte waarde eerst zelf uit, nooit overtypen van wat de code produceert.

## Hoe het in elkaar zit

| Pad | Wat |
|---|---|
| `src/lib/theory.ts` | pitch classes, akkoord-parser, toonsoorten, trapanalyse, transponeren, spelling per toonsoort |
| `src/lib/chords.ts` | hele akkoordgrepen met vingerzetting (open, E-vorm, A-vorm, verminderd) |
| `src/lib/fretboard.ts` | triad-grepen per omkering en snarenset |
| `src/lib/caged.ts` | halsnoten en de vijf CAGED-posities |
| `src/lib/keyfacts.ts` | voortekens, verwante toonsoorten, open akkoorden, capo-tip |
| `src/lib/constraints.ts` | de eisen van een quest en de controle daarop |
| `src/lib/audio.ts` | afspelen: Karplus-Strong snaren plus klik |
| `src/lib/useRecorder.ts` | opnemen via de geluidskaart |
| `src/lib/spiritMesh.ts` | de 3D-opbouw van een karakter |
| `src/content/keys.ts` | de 24 toonsoort-karakters |
| `src/content/challenges.ts` | de quests, los van toonsoort |
| `src/components/SongEditor.tsx` | de werkplek: drie kolommen |
| `src/components/SpiritStage.tsx` | één gedeeld WebGL-venster voor alle figuurtjes |

## Beslissingen die al genomen zijn

- **Quests staan los van toonsoort.** Je kiest per quest een metgezel; quests
  met `keySlots: 2` laten je er twee kiezen (van, naar).
- **Karakters**: 24 stuks, één per toonsoort, procedureel opgebouwd uit
  primitieven. In lijsten worden ze getekend op één gedeeld canvas met scissor,
  en ze bewegen alleen bij hover. Losse canvassen per rij kan niet, een browser
  geeft je maar een handvol WebGL-contexten.
- **react-three-fiber werkte niet** onder deze React-versie: geen enkele mesh
  kwam in beeld, ook geen kale kubus. Alles gaat rechtstreeks via three.js.
- **Opnames** staan als bestand op schijf onder `MAKEMUSIC_DATA` (standaard
  `.data/takes`), alleen de gegevens in de database. Op een server moet dat pad
  op een volume staan.

## Waar we gebleven waren

Werkend: quests, de werkplek met drie kolommen, akkoorden slepen of kiezen bij
hover, toonsoortenscherm met 3D-figuur, CAGED-hals en de hals vanuit de speler,
tweetaligheid, afspelen met tempo en klik, tekst per deel, en opnemen met keuze
van ingang.

Nog te doen:
1. **Loopen en loop-opnemen**: een lus over een deel of maatbereik, elke ronde
   een nieuwe take.
2. **Compen**: takes als lagen naast elkaar, per stuk kiezen wat je houdt.
3. **Uitrusting vrijspelen**: quests afronden geeft hoeden, brillen en
   voorwerpen voor het karakter waarmee je werkte. De slots staan er al, leeg.
4. **Gehoor-quests**: fragmenten herkennen (toonsoort, progressie).
