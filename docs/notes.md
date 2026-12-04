# Notes: lyrics en scripts, en emoji overal (4-12-2026)

Jasper: "er moet een scherm zijn die je ergens naast kan zetten zoals inspector of als aparte
scherm(en) met daarin een notion achtige tekst editor inclusief mogelijkheid voor emojis via emoji
picker (je moet emojis overal kunnen gebruiken trouwens) waarin je je lyrics kan schrijven of je
script kan schrijven plakken etc". Voor zangers en voor de voice-overcursisten van Stemacteren.

## Wat je krijgt

- **Notes-paneel** (`PanelId` `notes`), zoals de andere panelen: links of rechts (standaard rechts),
  breder slepen, tonen via View > Notes, het macOS-menu (`view:notes`), de rand, of commando
  `toggleNotes` (OhMyDAW Mod+Alt+N, Logic Mod+Alt+P zoals zijn Note Pad; TEMPLATE_REV 12). In Edit
  en in Mix. Rechtsklik op de kop: Open in its own window (de algemene route van
  `docs/vensters.md`, `panelWindows.ts`; het paneel hoefde daar niets voor te doen).
- **Meerdere notities per project**: tabbladen bovenin (Lyrics, Script, Notes, daarna Note n). +
  maakt er een, dubbelklik hernoemt (eigen dialoog), rechtsklik Rename of Delete (rood, alleen als
  er tekst in staat). Een project zonder notities toont een lege "Lyrics" die pas bij de eerste letter
  bewaard wordt.
- **Editor zoals Notion** (Tiptap 3 op ProseMirror, MIT): koppen 1 tot 3, tekst, vet, cursief,
  doorhalen, lijstjes, genummerd, afvinklijstjes, citaat, scheidingslijn. Markdown-sneltoetsen van
  Tiptap zelf: `#`, `##`, `###`, `-`, `1.`, `[]`, `>`, `---`, `**vet**`, `*cursief*`. `/` opent een
  menu met de blokken (typ om te filteren, pijltjes, Enter). Undo binnen de editor is die van
  ProseMirror; elke pauze van een halve seconde is een stap in de undo van het project ("Edit
  Lyrics"), dus Cmd+Z buiten de editor haalt hem ook weg.
- **Plakken**: uit Word (commentaar, stijlen, `mso-list`-opsommingstekens weg, Word-lijstjes worden
  echte lijstjes), Google Docs (de `<b style="font-weight:normal">`-omhulling doet Tiptap zelf goed)
  en pdf of platte tekst (zachte afbreekstreepjes en harde spaties weg, dubbele spaties samen, elke
  regel een blok, Markdown herkend via `textToDoc`). Wat het schema niet kent (kleuren, lettertypes,
  tabellen-opmaak) valt vanzelf weg.
- **Blokken aan een plek** (`attrs.at` in maten op een bovenste blok, zoals regions): het knopje
  met het vizier zet het blok onder de cursor op de playhead, nog een keer haalt het eraf. Het label
  staat in de kantlijn (maat, of maat.tel; zonder Bars|Beats-liniaal de tijd m:ss), klik erop
  springt erheen (`remoteLocate`). Tijdens afspelen licht het stuk op dat aan de beurt is: van het
  blok met de grootste plek die al voorbij is tot het volgende blok met een plek (`sectionAt`), en
  het schuift in beeld als je niet aan het typen bent.
- **Leesstand (Prompter)**: de notitie groot over het hele venster, het stuk van nu wit en op een
  derde van boven, wat geweest is donker. A−/A+ en spiegelen (glas van een teleprompter) per
  computer in `ohmydaw-prompter`. Klik op een blok met een plek springt erheen; spatie speelt;
  Esc sluit.
- **Emoji overal**:
  - In de editor: `:naam` (zoals Slack, na een spatie, vanaf twee letters) toont voorstellen;
    Enter of Tab zet. Het knopje ☺ in het paneel en het commando `emoji` (Mod+Alt+E, in alle
    templates) openen de volle kiezer op de cursor. Het /-menu heeft Emoji.
  - In elk gewoon tekstveld (spoornamen, regions, markers, projecttitels, workspace- en
    templatenamen, clipnamen, dialogen): een klein ☺ rechts in het veld zolang het focus heeft (alleen
    bij velden van 90 px of breder), `:naam` met voorstellen, en Mod+Alt+E. Niet in getallenvelden
    (`inputMode` numeric of decimal), wachtwoorden, of onder `data-noemoji`.
  - De systeemkiezer werkt ook: Ctrl+Cmd+Spatie of Edit > Emoji & Symbols op de Mac, Win+. op Windows.
  - **De focus blijft altijd in het veld.** Een hernoemveld legt vast bij blur en verdwijnt; daarom
    heeft de kiezer geen eigen invoerveld: typen terwijl hij open is zoekt (de toetsen worden in de
    capture-fase gevangen), klikken in de kiezer doet `preventDefault` op mousedown. Invoegen gaat met
    `setRangeText` plus een `input`-event, zodat React het als typen ziet.
  - Kiezer: zoeken (naam, delen van de naam, zoekwoorden), Recent (24, per computer in
    `ohmydaw-emoji-recent`), negen groepen, pijltjes, Enter, Esc. Zelf gebouwd; geen huidskleuren.
- **Emoji in de rest van het systeem**: de tijdlijn tekent namen met `fillText`, dat emoji in kleur
  tekent via het emoji-lettertype van het systeem. Bestandsnamen (export) mogen emoji (macOS, Windows
  en Linux kennen ze); `safeName` kort nu per zichtbaar teken in (`sliceGraphemes`), zodat er nooit
  een halve emoji (los surrogaat) in een naam komt. Projectmappen gebruiken `safe_name` in Rust, dat
  per teken telt. `withoutEmoji` staat klaar voor een plek die ze echt niet aankan.
- **DAWproject**: de notities gaan als tekst (eenvoudige Markdown, `notesToText`, een `## Naam` per
  notitie) in `Comment` van `metadata.xml`, na de regel "Exported from OhMyDAW". Importeren leest
  ze terug (`textToNotes`). Plekken (`at`) gaan niet mee: DAWproject kent geen notities met tijd.

- **Rechtsklik met de focus in de editor** (0.85.0 in de Mac-app: het menu van de kop ging meteen dicht):
  `useContextMenu().open` laat een editor of tekstveld met de focus eerst los, en `ContextMenu` negeert een
  blur van het venster in de eerste 400 ms na het openen (WKWebView stuurt er een bij zo'n rechtsklik). Geldt
  voor elk menu in de studio. Test: het blok "rechtsklikken terwijl de editor de focus heeft" in `notes.mjs`.

## Code

| Bestand | Wat |
|---|---|
| `src/lib/notes.ts` | `Note`, `notesOf`, `cleanNotes`, ankers (`anchorsOf`, `sectionAt`), tekst heen en terug |
| `src/lib/emoji.ts` | lijst lui laden, `searchEmoji`, recent, `graphemes`/`sliceGraphemes`, `withoutEmoji`, `colonQuery` |
| `src/lib/emojiData.ts` | gemaakt door `scripts/emoji-data.mjs` (108 KB, 36 KB gzip, lui geladen) |
| `src/components/studio/NotesPanel.tsx` | tabbladen, knoppen, playhead volgen; alles via props |
| `src/components/studio/NotesEditor.tsx` | Tiptap, ankers (`Anchors`, decoraties), /-menu, `:naam`, plakken; lui geladen |
| `src/components/studio/Prompter.tsx` | de leesstand, tekent het JSON-document zelf |
| `src/components/studio/EmojiPicker.tsx` | de kiezer (`emojiPicker.open`), `EmojiInputs` voor elk tekstveld |
| `src/i18n/notes.ts`, `notes.css` | teksten en stijl |

- **In EditWindow** alleen `notesPanel` (naast `browserPanel`), het commando, `notesTab` in de
  studiostand en `onChange` als functie op de nieuwste stand (`update((d) => d.notes = fn(d.notes))`).
  Zo kan het opslaan van de vorige notitie bij het wisselen nooit een oude lijst terugschrijven.
- **De playhead** komt uit `autoBar()` (autoLive.ts, gezet in `showPos`); een rAF-lus vergelijkt het
  stuk van nu en stuurt alleen bij een wissel een transactie (meta, niet in de undo).
- **Sneltoetsen van de studio** slaan contenteditable over (zoals input en textarea).
- **Bundel**: Tiptap en de emojilijst laden pas als het paneel of de kiezer opengaat.

## Testen

- `pnpm verify:theory` draait `scripts/verify-notes.ts`: ankers, tekst heen en terug, zoeken,
  graphemes, bestandsnamen en de rondgang door DAWproject.
- `.qa-out/site/notes.mjs`: tonen, Markdown, /-menu, `:naam`, de kiezer, plakken uit Word en pdf,
  ankers, labels, springen, leesstand, herladen, undo, emoji in een spoornaam, en alles in Mix.

## Nog niet

- Huidskleuren in de kiezer; eigen emoji.
- Een blok aan een regio of marker koppelen (nu een vaste plek in maten).
- Samen typen in hetzelfde project (twee vensters: het laatst bewaarde wint).
- Notities in de telefoon-remote (leesstand op een tablet in de opnameruimte).
