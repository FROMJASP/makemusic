# Sends en aux-sporen

Plan van 3-12-2026. Jasper koos sends en aux-sporen na de MIDI-sporen. Ontwerpregel (Jasper, 3-12-2026):
geen aparte spoorsoorten waar het kan; wat een spoor is volgt uit wat je ermee doet, zoals in REAPER.

## Keuze: geen soort "aux"

Elk spoor kan sends ontvangen. Een aux is een gewoon audiospoor (`kind` `audio` of leeg) zonder regions
dat minstens één send ontvangt (`isAux` in `src/lib/sends.ts`). Het scherm leidt het af: de spoorkop laat
dan opnemen, ingang en takes weg en toont een klein AUX-teken. Neem je er toch iets op, dan is het weer
een audiospoor dat ook sends ontvangt, net als in REAPER.

Groepen (`kind: "group"`) blijven zoals ze zijn: een bus voor hun leden, met de bestaande regels (een groep
zit nooit in een groep, leden worden ingesprongen getoond). Een groep kan ook sends ontvangen en sturen.
Waarom niet alles op één hoop: de groep is ook een indeling in het scherm (inklappen, leden), dat is meer
dan routing. De motor behandelt ze wel hetzelfde: elk spoor dat iets ontvangt (leden of sends) krijgt een
busbuffer.

## Wat een send is

`TrackSpec.sends?: Send[]`, van boven naar beneden:

| veld | betekenis |
|---|---|
| `id` | vast, voor automation (`send:<id>`) |
| `to` | het id van het spoor dat ontvangt |
| `db` | niveau in dB (standaard 0; -100 en lager is niets) |
| `pan` | -1 tot 1, eigen pan van de send (bij aanmaken die van het spoor) |
| `pre` | pre fader: na de inserts, vóór fader en volumelijn |
| `off` | uitgezet (de send blijft bewaard) |

Signaalweg per spoor: bron, inserts, Ø, [pre-send], fader en volumelijn, [post-send], pan, uitgang.

- **Post fader** (standaard): het signaal na fader en volumelijn, vóór de pan van het spoor, maal het
  sendniveau (en zijn lijn), door de pan van de send, naar de ingang van het doel.
- **Pre fader**: hetzelfde, maar vóór de fader en de volumelijn. Ø telt wel mee.
- **Pan-wet**: die van een StereoPannerNode, zoals overal: mono-wet voor een mono signaal, stereo-wet
  voor stereo. Een spoor dat iets ontvangt is stereo (de bus), dus zijn eigen mono bron klinkt links en
  rechts gelijk (zo doet de browser het ook: de ingang wordt tweekanaals).
- **Dempen**: een spoor dat niet te horen is (demp, of solo elders) stuurt ook niets, ook niet pre fader.
- **Automation**: sleutel `send:<send-id>`, in dB, op de schaal van de fader, net als `volume`. Met een
  lijn geldt de lijn, niet `db`.

## Geen kringen

Randen in de graaf: lid naar groep, en elke send van bron naar doel. Een send naar jezelf of een send die
een kring maakt wordt geweigerd (`canSend`). Wat toch in een project staat (oude data, handwerk) laat
`liveSends` weg: een send die een kring zou sluiten telt niet. Een send naar een spoor dat er niet meer
is (verwijderd, Ctrl+Z zet terug) telt ook niet; zo blijft "verwijderen zonder verlies" werken.

`routeOrder` geeft de volgorde waarin gerekend wordt: eerst wat niets ontvangt, dan elk ontvangend spoor
pas als alles wat erin speelt klaar is (topologisch, bij gelijke stand de volgorde van de sporen).

## Solo en mute

- Solo op een spoor: alles waar het in speelt (zijn groep, het doel van zijn sends, en zo verder) klinkt
  mee, tenzij gedempt. Zo hoor je de galm van een gesoloed spoor.
- Solo op een groep: de leden klinken mee (zoals nu).
- Solo op een aux: alleen de aux (zoals in Pro Tools); zet solo safe op de aux als hij altijd mee moet.
- Solo safe werkt op elk spoor, dus ook op een aux.

Rekenregel: `audibleOf` in `sends.ts` (uit EditWindow gehaald, met tests).

## Snel een galm

Rechtsklik in een leeg send-vak: "New aux with Reverb" (en "New aux with Delay"). Dat maakt een
audiospoor "Reverb" met de reverb op 100% nat, uitgang naar de master, en een send ernaartoe (post fader,
0 dB, pan van het spoor). Met meer sporen gekozen krijgen ze allemaal een send naar dezelfde aux.
`newAux` in `sends.ts`.

## Drie paden die gelijk klinken

- **Mixer** (`mixer.ts`): per send een GainNode (niveau en lijn) en een StereoPannerNode naar de ingang
  van het doel; pre fader tapt na de inserts (via een Ø-knoop), post fader na de volumelijn.
- **Export** (`bounce.ts`): `channelIn` geeft de pre- en post-tap terug; eerst alle kanalen, dan de
  sends verbinden. Een stem van een bron is alleen zijn eigen weg (zonder sends); een stem van een aux
  is de aux met wat erin gestuurd wordt.
- **Motor** (`arrange.rs`): `TrackSpec.sends` (`to`, `db`, `pan`, `pre`, `auto` in seconden). Elk spoor
  dat ontvangt krijgt een busbuffer. Sporen zonder busbuffer zoals nu (een spoor met sends rekent niet
  op een werkthread); daarna de busporen in `routeOrder` per laag: een laag is alles waarvan de
  ingangen klaar zijn, zodat de bundel van plug-ins (stap 6c) per laag werkt. Een busspoor met eigen
  regions telt die eerst in zijn bus.
- **PDC**: een spoor leest zijn regions zo veel eerder als de langste weg vanaf hem (zijn keten plus de
  langste van: uitgang, elk send-doel, verder tot de master). Een kortere weg krijgt een vertraaglijn
  van het verschil. Alleen plug-ins van anderen tellen (zoals nu).

`verify:parity` krijgt een variant "sends": pre en post, een aux met reverb, een send met een lijn, een
aux in een groep. Moet onder -50 dB.

## Gebouwd (3-12-2026, app 0.42.0)

Stap 1 tot en met 5 hieronder zijn af. `verify:parity` variant `sends` haalt -101 dB (pre en post, een send met een
lijn, aux naar aux, een aux in een groep, een spoor met eigen geluid dat ook een send ontvangt). Een app tot en met
0.32 laadt het scherm van de server en kent geen sends in de motor: daar klinken ze in de app niet (wel in de export).
De vertraaglijnen voor PDC zijn 16384 monsters lang (340 ms bij 48 kHz) en er zijn er 32; daarboven geen compensatie.

## Volgorde van bouwen

1. Dit plan, `sends.ts` met tests in `verify:theory` (graaf, kringen, volgorde, solo, aux-herkenning,
   aanmaken).
2. Mixer en export.
3. Motor (na de commits van de MIDI-sessie en stap 5): spec, busbuffers, volgorde, PDC, tests.
4. Scherm: send-vakken onder de inserts in Mix en inspector, het losse Mix-venster, automation-lijn,
   rechtsklikmenu, AUX in de spoorkop.
5. `verify:native`, `verify:parity`, headless test, devlog met beeld, uitbrengen.

Later: een send op de ingang tijdens meeluisteren (galm op de koptelefoon bij opnemen), sends naar de
master-ingangen van een andere uitgang. Sidechain is gebouwd: zie `docs/sidechain.md`.
