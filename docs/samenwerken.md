# Samen in één project werken (plan)

Stand: 4-12-2026. Alleen een plan, nog niets gebouwd. Coördinator (namens Jasper): "Wat Pro Tools Cloud, Bandlab en
Soundtrap doen, welke delen van het project via de server gaan (we sturen al patches) en wat er met het geluid gebeurt
(dat staat nooit op de server)."

## Hoe anderen het doen

Volgens hun eigen documentatie, niet zelf getest.

| | Hoe | Geluid | Tegelijk |
|---|---|---|---|
| **Pro Tools (Cloud Collaboration, Avid Cloud)** | Een project in de cloud. Per spoor zet je "upload", de anderen krijgen dat spoor binnen; wie een spoor heeft gemaakt is de eigenaar. Chat erbij. | Naar de cloud van Avid (opslag hoort bij het abonnement). | Nee, om de beurt per spoor: upload, de ander downloadt. |
| **BandLab** | DAW in de browser en de app. Je nodigt mensen uit voor een project; elke opslag is een revisie. | In de cloud van BandLab. | Deels: je ziet elkaars versie na opslaan, geen gelijktijdig bewerken van hetzelfde stuk. |
| **Soundtrap** | DAW in de browser, echt tegelijk: je ziet de anderen bezig, met chat en een videogesprek. | In hun cloud. | Ja, live. |
| **Ableton, Logic, Cubase, REAPER** | Niets ingebouwd; mensen delen projectmappen (Dropbox, Splice) of stems. | Waar de gebruiker het zet. | Nee. |

Wat opvalt: wie live samen laat werken (Soundtrap) of bestanden verstuurt (Pro Tools, BandLab), bewaart het geluid zelf.
Bij ons staat het geluid nooit op de server, en dat blijft zo. Dat is ons verschil, maar het betekent wel dat het geluid
op een andere manier van de ene computer naar de andere moet.

## Wat we al hebben

- **Het project is klein** (een paar KB tot een paar MB, nooit geluid) en gaat als **patch** naar de server:
  `PATCH /api/songs/[id]` met alleen het verschil (`songPatch.ts`: `diff`, `apply`, `rebase`), met `songs.version` en een
  409 bij een tweede schrijver, die zijn wijziging dan opnieuw op de nieuwe stand zet. Twee vensters of twee computers
  van dezelfde gebruiker kunnen dus al tegelijk opslaan zonder elkaar te overschrijven.
- **Meer vensters** (`windowSync.ts`): één baas, de rest stuurt hun verschil en krijgt het verschil van de baas terug,
  eens per beeld. Met wat er gedeeld is (`SharedStudio`: cursor, selectie, lus) en wat per venster is (zoom, scroll).
  Dat is precies het patroon voor samenwerken, alleen nu over het netwerk en met meer baasjes.
- **Remote** (`docs/remote.md`): een eigen WebSocket-protocol tussen app en telefoon, met koppelen en tokens per apparaat.
- **Ontbrekende audio**: een take die hier niet is staat al in het project, zegt dat op het blok en kan teruggezet
  worden (Locate). Een take die nog onderweg is van een ander, is daar een variant van.
- **Accounts** met e-mail, Google en Discord; elke route controleert de eigenaar (`ownsSong`).

## Wat via de server gaat, en wat niet

| Wat | Waar | Waarom |
|---|---|---|
| Het project (sporen, regions, MIDI, automation, mix, notities, ARA-archieven, plug-in-toestanden) | Server, als patches | Klein, en de server is de scheidsrechter van de volgorde (`version`). |
| Wie er in een project zit, wie waar kijkt (aanwezigheid, cursor, selectie, welk spoor) | Server, alleen doorgeven (WebSocket), niet bewaren | Vluchtig; bewaren heeft geen zin. |
| Opmerkingen en chat bij een plek in het stuk | Server (klein, tekst) | Moet er ook zijn als de ander offline is. |
| **Geluid (takes, geïmporteerde bestanden, gerekende takes)** | **Nooit op de server.** Van computer naar computer (WebRTC), de server zet alleen de verbinding op | Afspraak met Jasper; ook eerlijker en goedkoper. |
| Instellingen per persoon (indeling, sneltoetsen, zoom, workspace) | Blijft per persoon | Iedereen zijn eigen DAW. |

### Het geluid: van computer naar computer

- Elke take heeft al een vaste id en is na opnemen een bestand (projectmap) of staat in IndexedDB. Een take die bij
  iemand ontbreekt vraagt zijn client aan de anderen in het project ("wie heeft t-123?"), via de server als postbode
  voor de WebRTC-handdruk (alleen de handdruk, nooit geluid; STUN zegt een computer wat zijn adres is). **Geen TURN van
  ons**: lukt een directe verbinding niet, dan gaat het geluid nooit via onze server (zie "Besluit" hieronder). De eerste die hem heeft stuurt hem in stukken met een controlesom, de ontvanger zet hem in zijn
  projectopslag. Zolang hij onderweg is: het blok toont "Downloading 45%" in plaats van "Missing".
- **Niemand online die hem heeft?** Dan blijft hij ontbrekend tot iemand die hem heeft de app opent. Dat is de prijs van
  "nooit op de server". Een uitweg die het principe houdt: wie dat wil koppelt zijn eigen opslag (een map in Dropbox of
  iCloud, of eigen S3); dan gaat het geluid daarheen en niet naar ons. Dat is een tweede stap.
- Opnemen bij de één: de takes komen meteen in het project (zoals nu), het geluid volgt zodra de opname klaar is.
  Live meeluisteren met elkaar (zoals Audiomovers) is iets anders en hoort niet in deze stap.
- Gerekende dingen (freeze, region-FX, stretch) hoeven niet verstuurd: elke computer rekent ze zelf uit het origineel.
- Grootte: een uur stereo op 48 kHz float is ~1,4 GB; als FLAC (we hebben een eigen encoder) ongeveer de helft. Versturen
  als FLAC, bewaren zoals nu.

## Tegelijk bewerken

- **Live**: per open project een WebSocket naar de server (zoals Remote, maar via ohmydaw.com). Elke client stuurt zijn
  patch met de versie waar hij op bouwde; de server legt hem vast (zoals PATCH nu) en stuurt hem met het nieuwe
  versienummer door naar de anderen. Wie achter liep doet wat de 409 nu al doet: `rebase` en opnieuw. Zo blijft de server
  de enige plek die de volgorde bepaalt, en hoeft er geen nieuwe rekensom (geen CRDT) bij voor de eerste versie.
- **Botsingen**: twee mensen verzetten dezelfde fader tegelijk: de laatste wint, de ander ziet hem verspringen.
  Twee mensen voegen een region toe: allebei blijven (lijsten worden aangevuld, `rebase`). Eén haalt een spoor weg waar de
  ander in werkt: het spoor verdwijnt bij de ander, met een melding en Undo (verwijderen gooit niets weg, zie
  "Verwijderen zonder verlies").
- **Spoor claimen** (zoals de eigenaar in Pro Tools, maar los): rechtsklik "Claim track" maakt een spoor even van jou; de
  anderen zien je kleur en naam op de kop en kunnen het niet bewerken tot je het loslaat of weggaat. Optioneel, niet
  verplicht.
- **Undo**: ieder zijn eigen undo, alleen over zijn eigen stappen (de omgekeerde patch van wat jij deed, opnieuw op de
  stand van nu gezet). Undo History toont per stap wie het deed.
- **Aanwezigheid**: wie er in het project zit (avatars rechtsboven), ieders cursor en selectie in zijn kleur op de
  tijdlijn (het `SharedStudio`-idee, maar per persoon), en een "volg"-knop: jouw beeld volgt het zijne.
- **Afspelen blijft per persoon.** Iedereen speelt op zijn eigen computer met zijn eigen motor; samen luisteren is een
  latere stap (één persoon speelt af, de anderen horen een stream).
- **Plug-ins** die de ander niet heeft: het insert blijft staan met "Missing plug-in" en laat het geluid ongemoeid; zijn
  toestand blijft bewaard, dus wie hem wel heeft hoort hem gewoon.

## Rechten

- Tabel `project_members` (project, gebruiker, rol: owner, editor, viewer) en `project_invites` (link met token, of per
  e-mail; verloopt). Elke route en elk WebSocket-bericht controleert de rol (waar nu `ownsSong` staat komt `canEdit` of
  `canView`). Een viewer krijgt patches maar mag er geen sturen.
- Lokale projecten (zonder account) en projectmappen op schijf: eerst "Add to my account" (bestaat al), dan delen.
- Weggaan of verwijderd worden: het project blijft bij de anderen; je eigen geluid blijft op je eigen computer.

## Stappen (voorstel)

1. **Delen zonder live**: leden, uitnodigen, rechten, de projectenlijst toont gedeelde projecten, opslaan zoals nu
   (patches met versie, ook van anderen), "Herladen" als er een nieuwe versie van een ander is. Geluid: ontbreekt bij
   de ander tot stap 3.
2. **Live**: WebSocket per project, patches direct naar de anderen, aanwezigheid, cursors, eigen undo.
3. **Geluid van computer naar computer**: WebRTC met de server alleen als postbode voor de handdruk, takes in stukken met
   controlesom, voortgang op het blok. Daarna eigen opslag van de gebruiker (Dropbox, S3) en een zelf ingestelde TURN.
4. **Opmerkingen en chat** op een plek in het stuk (bestaat half: Notes met een plek).
5. **Spoor claimen**, samen luisteren.

## Besluit (Jasper, 4-12-2026)

"Voor een opensource project kan onze server niet gebruikt worden om audio tussen mensen te delen." Dus:

- **Geluid gaat nooit via een server van ons**, ook niet doorgegeven zonder opslag. Geen TURN op iam-main.
- Wel toegestaan: het project als patches, aanwezigheid en opmerkingen (geen geluid), en de server als postbode voor de
  WebRTC-handdruk (een paar honderd bytes, nooit geluid).
- Geluid komt alleen bij de ander via: (1) een directe verbinding tussen de computers (WebRTC peer-to-peer), (2) de
  **eigen opslag** van de gebruiker (Dropbox, Google Drive, iCloud-map of eigen S3; Jasper koos dit als uitweg), of
  (3) een TURN-server die de gebruiker **zelf** instelt (adres in Setup, net als bij REAPER of Jamulus).
- Lukt geen van drieën, dan blijft de take "Missing (waiting for <naam>)" tot het wel lukt.
- Kosten voor ons: alleen de bestaande server voor patches; samenwerken is dus voor iedereen gratis.
- Als ook de handdruk en de patches via onze server te veel blijkt: dan valt de feature weg (Jasper: "dan moet die
  feature eruit"). Eerst voorleggen voor er gebouwd wordt.

## Open vragen voor Jasper

- Hoeveel mensen tegelijk in één project (2 tot 4, of een klas van Stemacteren met 20 kijkers)? Dat bepaalt of viewers
  apart moeten.
