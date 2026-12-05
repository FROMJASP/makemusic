# Workspaces delen, stemmen en reageren

Jasper (5-12-2026): "er moet een mogelijkheid komen voor mensen om hun workspace met elkaar te delen en dat mensen
kunnen voten en commenten als ze eentje cool vinden. Dit moet wel op veilige manier natuurlijk zonder performance
loss. Al je dingen customised samen noemen we je workspace."

## Wat een gedeelde workspace is

Alleen tekst (JSON), een paar KB. Nooit geluid, nooit een project, nooit iets persoonlijks.

| Deel | Bron | Schoonmaak |
|---|---|---|
| Indeling: panelen, spoorkoppen, gereedschapsbalk, breedtes, meters | `Layout` (zonder accentkleur) | `cleanLayout` |
| Studio: linialen, raster, Click, master verborgen, scherp volgt selectie, video | `WorkspaceStudio` | `cleanWorkspaces` plus een vaste lijst linialen |
| Always recording (minuten, zichtbaar) | `CaptureSettings` | getallen begrensd |
| Startsporen van een nieuw project (alleen namen) | `Workspace.starter` | platte tekst, hoogstens 16 sporen |
| Luidheidsdoel van de export | `Workspace.loudness` | getallen begrensd |
| Sneltoetsen: template en toetsen per commando | `HotkeySet` | alleen bestaande commando's, alleen toetsen die `comboValid` kent |
| Muis per handeling | `MouseMods` | `cleanMouse` |
| Thema: `layout.theme` (id) en het uiterlijk `layout.look` | `Layout` | `cleanLayout` (nieuwe velden van de indeling, zoals `opens`, gaan zo vanzelf mee) |
| Een eigen thema als hele object (alleen als `layout.theme` ernaar wijst; een ingebouwd gaat als id) | `Theme` | `cleanTheme` (alleen `#hex`-kleuren van bekende tokens), naam via `plainText`; `layout.theme` wordt het id ervan |

Alles gaat bij het delen en op de server door `cleanSharedPayload` (`src/lib/workspaceShare.ts`, zonder React, dus
scherm en server dezelfde regels). Die bouwt een nieuw object uit een vaste lijst velden: onbekende sleutels vallen
weg, tekst is platte tekst, getallen zijn begrensd. Na het schoonmaken mag het hooguit 32 KB JSON zijn, anders
weigert de server.

## Datamodel (`drizzle/0010_shared_workspaces.sql`)

- `shared_workspaces`: id, user_id (weg met het account), name, about, looks_like (`protools`, `logic`, `ableton`,
  `cubase`, `reaper`, `ohmydaw` of leeg), data (jsonb, het schoongemaakte object), votes en comments (tellers,
  bijgewerkt in dezelfde transactie), reports, hidden (door de maker), removed (door beheer), created_at, updated_at.
- `shared_workspace_votes`: (workspace_id, user_id) als sleutel: één stem per gebruiker per workspace.
- `shared_workspace_comments`: id, workspace_id, user_id, body (platte tekst), removed, created_at.
- `shared_workspace_reports`: workspace_id, comment_id (0 = de workspace zelf), user_id, reason; uniek per
  (workspace, comment, gebruiker).
- `users.role`: `admin` voor Jasper, anders leeg.

Indexen: populair `(votes desc, created_at desc, id)` en nieuw `(created_at desc, id)`, allebei alleen over
zichtbare rijen (`where not hidden and not removed`); reacties `(workspace_id, created_at)`.

Volgorde van uitrollen: de migratie op prod, dev en de mini-DB, pas daarna de code.

## Veiligheid

- Kijken mag iedereen. Delen, stemmen, reageren en melden alleen met een account (`currentUser`, anders 401).
- Limieten per gebruiker: hoogstens 20 gedeelde workspaces, 10 nieuwe per dag, 30 reacties per uur, 200 stemmen per
  uur, 20 meldingen per dag. Tellen gebeurt in de database (geen geheugen dat bij een herstart leeg is), behalve
  stemmen (in het geheugen, want een stem kost niets).
- Naam (60), uitleg (300) en reacties (500 tekens) zijn platte tekst: `plainText` haalt stuurtekens, tags (`<...>`),
  markdown-links (`[tekst](adres)` wordt `tekst`) en kale adressen (`http://...` wordt `[link]`) weg. React toont
  het als tekst, nooit als HTML.
- Melden: elke ingelogde gebruiker één keer per workspace of reactie. Vanaf 3 meldingen verdwijnt het uit de
  galerij tot beheer kijkt.
- De maker kan verbergen (en weer tonen) en weghalen. Beheer (`users.role = 'admin'`) kan alles weghalen en ziet een
  lijst meldingen.
- Geen e-mailadressen. Getoond wordt alleen `users.name`; zonder naam "Someone".
- Eén stem per gebruiker per workspace (primaire sleutel), de teller in dezelfde transactie.

## Prestaties

- De galerij laadt 30 tegelijk met een cursor (keyset, geen offset), zonder `data`: alleen naam, maker, tellers en
  een klein voorbeeld (`preview`, een paar honderd bytes die het scherm tot een tekening maakt).
- Pas bij openen van een workspace komt `data` en de eerste 50 reacties.
- Toepassen gebeurt lokaal (`applyWorkspace`, de sneltoetsen en de muis); de studio merkt niets.
- Niets hiervan draait in de studio zolang het venster dicht is.

## In het scherm

- View > Workspace: "Browse shared…" en "Share this workspace…" (straks ook in het Customize-venster van sessie
  customize-browser, zelfde handeling via `openSharedWorkspaces`).
- Galerij (`SharedWorkspaces.tsx`): sorteren op Popular en New, filter "Looks like" Pro Tools, Logic, Ableton, ...,
  zoeken op naam. Elke kaart een tekening van de indeling (`WorkspacePreview`: balk, panelen, spoorkoppen links of
  rechts, linialen), naam, maker, stemmen en reacties.
- Openen: grotere tekening, wat erin zit, stemmen, reacties, melden. Knoppen:
  - **Try**: zet indeling, studio, sneltoetsen en muis, en onthoudt eerst je eigen stand (`sharedTry.ts`, ook na
    herladen). Een balk onderin: Keep (bewaar als eigen workspace) of Revert (alles terug).
  - **Save as my workspace**: een eigen workspace, de sneltoetsen als eigen set.
- Delen: naam, korte uitleg, "Looks like", wat meegaat (vinkjes voor sneltoetsen en muis), dan Share.
- Je eigen gedeelde workspaces: verbergen, tonen, weghalen (rode bevestiging).

## Testen

- `verify:theory` draait `scripts/verify-workspaceshare.ts`: HTML, scripts, onbekende sleutels, te lange tekst en te
  grote objecten gaan eraf of worden geweigerd; een goede workspace komt er gelijk uit.
- Headless `tests/e2e/workspaceshare.mjs` tegen een draaiende server met de mini-DB: delen, galerij, stemmen (twee
  keer telt één), reageren met HTML (komt terug als tekst), melden, verbergen, Try en Revert, en uploads met een
  script of 1 MB die geweigerd worden.

## Thema bij toepassen

Try en Save zetten een meegegeven thema bij je eigen thema's (`adoptTheme` in sharedTry.ts). Heb je al een thema met
dat id met andere kleuren, dan krijgt het gedeelde een nieuw id: nooit iets van jou overschrijven. Revert haalt thema's
weg die Try erbij zette; Keep houdt alleen het thema dat in gebruik is.
