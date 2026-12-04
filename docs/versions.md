# Versies van het project

Stap 5 van de lijst na `docs/gaten.md` (4-12-2026, app 0.195.0). Een projectmap bewaarde al eerdere versies in
`Session File Backups` (crate `ohmydaw-project`: hoogstens elke vijf minuten een, de nieuwste twintig blijven, zie
`docs/projectmappen.md`). Nu staan ze ook in het scherm, zoals de backups van Pro Tools en de versies van Logic.

## Gebruik

Klik op de projectnaam bovenin, **Versions…** (alleen bij een project in een map, alleen in het hoofdvenster). Een
venster met **Now** bovenaan en daaronder de versies, nieuwste eerst, met hun tijd ("Today 09:05", "Yesterday 17:40",
"1 Dec 15:02", een ander jaar erbij) en grootte. Kies er een: eronder hoeveel sporen en regions erin zitten.
**Restore** zet hem terug:

1. Eerst wordt wat er nu staat meteen een versie (`project_backup_now`, na de lopende opslag), ook binnen vijf minuten.
2. Dan komt alles uit de versie terug, behalve hoe het venster erbij staat (`studio`: zoom, cursor, panelen), in één
   undo-stap ("Restore ..."). Undo gaat dus terug, en na sluiten staat de vorige stand nog in de lijst.

Geluid hoort niet bij een versie: takes blijven in `Audio Files`. Een take die je sindsdien met opruimen weggooide,
ontbreekt na terugzetten (de gewone melding met Locate).

## Hoe

- Rust (`project/src/lib.rs`): `versions` (nieuwste eerst: naam, tijd in ms, bytes), `read_version` (alleen een kale
  bestandsnaam met `.ohmydaw` in `Session File Backups`, nooit `..` of een map), `backup_now` (zelfde regel als
  `backup`, zonder de vijf minuten). Commando's `project_versions`, `project_version_read`, `project_backup_now` in
  `src-tauri/src/projects.rs`, achter `Projects::check` zoals de rest.
- Scherm: `src/lib/versions.ts` (`versionLabel`, `versionSummary`, `restoreData`), `ProjectBackend.versions`,
  `readVersion`, `backupNow` (alleen `folderProject.ts`), venster `VersionsWindow.tsx`, teksten `src/i18n/versions.ts`.

Projecten op de server of in de browser hebben geen versies; daar is undo de weg terug.

## Testen

- `cargo test -p ohmydaw-project versies_lijst_lezen_en_nu_bewaren` (volgorde, lezen, buiten de map geweigerd).
- `scripts/verify-versions.ts` (in `verify:theory`): de namen in lokale tijd, ook over de jaargrens; de samenvatting;
  terugzetten houdt het venster.
- `.qa-out/site/versions.mjs`: nagebootste app met twee versies op "schijf": de lijst, de samenvatting, Restore (eerst een
  versie van 120, dan 90 en drie sporen, ook op schijf), undo. `DEVLOG=1` maakt `public/devlog/versions.jpg`.
