# Zware sessies en de studio in de app

Plan van 3-12-2026. Jasper: "Onze daw moet in de meest zware scenario's, denk aan 100+ mics voor een
orkestopname met mogelijk plugins op tracks, zo efficiënt mogelijk de computer van de gebruiker
gebruiken voor een zo smooth mogelijke ervaring."

## Het antwoord in het kort

De stack klopt: een motor in Rust, Tauri als schil, de interface in webtechniek met React.
Geen van de knelpunten hieronder komt door die keuze. Ze zitten in hoe de motor nu rekent, laadt en
opneemt, en in hoe de tijdlijn getekend wordt. Dat lossen we op binnen deze stack.

Twee dingen veranderen wel:
- **De studio komt in de app** in plaats van van ohmydaw.com. De server blijft voor de site, accounts
  en sync.
- **Next.js alleen nog voor de site.** De studio wordt een statische build die in de app zit (een
  static export van Next of een losse Vite-build; zie stap 3).

Andere stacks heb ik bekeken en niet gekozen:
- **Native UI (JUCE, Qt):** maanden herschrijven, en we verliezen de snelheid waarmee we de interface
  aanpassen. Die aanpasbaarheid is onze usp.
- **Electron:** overal dezelfde Chromium, maar een veel zwaardere app. Zwaar rekenwerk gebeurt toch in
  de motor, dus Chromium wint daar niets.
- **egui of iced in Rust:** voor een DAW-interface met zoveel panelen nog niet rijp genoeg.

## Het doel: de meetlat

Een orkestsessie die soepel moet lopen op een gewone moderne computer (Apple M1/M2 of een 8-core pc,
16 GB):

| | |
|---|---|
| Opnemen | 128 ingangen tegelijk, 48 kHz, 2 uur zonder te stoppen, nul uitval |
| Afspelen | 150 sporen, gemiddeld 3 plug-ins per spoor, 16 groepen, buffer 128 tot 256 |
| Geheugen | onafhankelijk van de lengte van de opnames (geen gigabytes per uur) |
| Scherm | 60 beelden per seconde bij scrollen, zoomen en afspelen met 150 sporen in beeld |
| Openen | een sessie van 150 sporen en 2 uur binnen 5 seconden speelklaar |

## Nulmeting (3-12-2026, Mac mini van Jasper, `--example orchestra`)

| | |
|---|---|
| Opnemen, 128 ingangen x 60 s (1,5 GB), per kanaal | 21x sneller dan realtime, 525 MB/s (de schrijfthread; realtime is 25 MB/s) |
| 128 takes knippen uit die opname | 0,24 s (2 ms per take; leest alleen het eigen kanaal) |
| Afspelen, 150 sporen met EQ en compressor, 16 groepen, buffer 128 | 21% van één kern; mediaan 21%, 99% 22%, zwaarste buffer 29% van de beschikbare tijd |
| Geheugen (alles nog in RAM) | 0,69 GB per mic per uur; 128 mics x 2 uur is 177 GB |

Stap 1 (opnemen per kanaal) is daarmee af. Afspelen met eigen effecten past ruim op één kern; de rek
zit in plug-ins van anderen (stap 6) en in het geheugen (stap 3).

### Stap 3: afspelen van schijf (3-12-2026, app 0.30.0)

| | |
|---|---|
| 128 sporen van schijf, 20 s in echte tijd met de leesthread ernaast | 0 missers |
| Geheugen | hoogstens 134 MB (1,0 MB per spoor), wat de lengte ook is; uit het geheugen was dat 1,5 GB voor 60 s |
| Starten (de eerste seconde vooraf laden) | 20 tot 25 ms |
| Rekentijd | 6% van één kern; 99% van de buffers onder 15 tot 20% |
| Klank (`DISK=1 pnpm verify:parity`) | precies gelijk aan uit het geheugen, ook tape-stand en effecten |

Stap 4 (golfvormen uit peakbestanden, 0.30.1): het scherm vraagt de motor alleen het stuk in beeld op de
resolutie van het scherm; de motor rekent per bestand één keer een peaktabel (een paar MB per uur) en
leest bij ver inzoomen de monsters zelf. De browser pakt in de app geen takes meer uit om te tekenen.

Scherm met 150 sporen (productiebuild, `.qa-out/site/heavyui.mjs` tegen dev.ohmydaw.com): scrollen,
zoomen, een spoor kiezen en afspelen lopen op 60 beelden per seconde (zwaarste beeld 66 tot 100 ms,
een handvol keer). Op de dev-server is zoomen 0,7 s per beeld: dat zijn de ontwikkeltools van React en
Next, niet de app. Wel gevonden: snel achter elkaar sporen toevoegen liep bij 53 tot 148 sporen vast op
"Maximum update depth" (een extra tekening per spoor door `setMonitor`); opgelost in useRecorder.

Plug-ins van anderen (`--example plugin_load <sporen> <per spoor>`, AUBandpass, buffer 128, 3-12-2026
op een rustige Mini): 8 plug-ins mediaan 2%; 128 plug-ins mediaan 37% en 9 van 1125 buffers te laat;
450 plug-ins mediaan 82%, 145 te laat, en 194 laadden niet (één host had plek voor 256). Stap 6a: meer
hosts (een nieuwe als de vorige vol is, een spoor houdt zijn plug-ins in één host): alle 450 laden. Meer
hosts vroeg vullen maakt het zonder batching trager (elke host moet per verzoek wakker worden); dat
komt met 6b (een keten in één verzoek) en 6c (alle hosts tegelijk, één keer wachten per buffer).

Stap 6b (0.31.0): plug-ins die achter elkaar op een spoor staan (in dezelfde host) gaan in één verzoek;
de host geeft de uitgang van de een door aan de volgende (`next` per vak in het gedeelde geheugen) en
wordt één keer gewekt. Uitvoer bit voor bit gelijk aan één voor één (`OHMYDAW_NO_CHAIN=1` om te
vergelijken). 32 sporen x 3: mediaan 7% in plaats van 12%, zwaarste buffer 36% in plaats van 66 tot
124%. 150 x 3 (op een drukke Mini): mediaan 91% in plaats van 253%.

Stap 6c (0.32.0): alle hosts rekenen tegelijk. Per buffer zet de motor eerst elk spoor met plug-ins
van anderen klaar tot aan die plug-ins (`begin_chain`: render, eigen effecten ervoor, geluid naar het
eerste vak, het begin-vak in de bundellijst van zijn host, `Bridge::queue`), wekt dan elke host één
keer (`Hosts::kick`, één verzoek met `BATCH` en het aantal ketens, shm VERSION 3), en mengt daarna in
de gewone volgorde: sporen zonder plug-ins terwijl de hosts rekenen, en bij een klaargezet spoor de
uitkomst ophalen (`finish_chain`, `Bridge::collect`) en de rest van de keten. Groepen met plug-ins
krijgen na hun leden een eigen bundel. Eén wachtgrens per buffer (`Mixdown::deadline`, live 60% van de
buffertijd, ook voor de master) in plaats van 60% per verzoek; is hij op, dan gaat de rest ongemoeid
door en telt de host één keer als te laat. Een los verzoek naar een host met een lopende bundel
(een keten die over twee hosts verdeeld is) wacht eerst tot die bundel af is (`settle`). Nu elke host
één keer per buffer wakker wordt, loont spreiden: een nieuwe host na 32 plug-ins (`per_host`, was 256),
tot één per kern. `OHMYDAW_NO_BATCH=1` en `OHMYDAW_PER_HOST=<n>` om te vergelijken.

Klank: offline (`OFFLINE=1` in `plugin_load`, nooit te laat) bit voor bit gelijk met en zonder bundels
en ketens, 40 x 3 en 150 x 3, met 2 en met 11 hosts. Gemeten (AUBandpass, buffer 128, oud en nieuw om
en om, twee rondes, Mini met load 4 tot 5 en een headless Chrome van een andere sessie):

| | 0.31.0 | 0.32.0 |
|---|---|---|
| 8 x 1 | mediaan 2%, zwaarste 11 tot 46% | 1%, zwaarste 6 tot 8% (1 host) |
| 32 x 3 | 12 tot 13%, 99% 18 tot 46%, 0 tot 3 te laat | 3 tot 4%, 99% 7 tot 18%, 0 te laat (3 hosts) |
| 128 x 1 | 37%, 99% 59 tot 80%, 2 tot 8 te laat | 8 tot 10%, 99% 16 tot 33%, 0 tot 1 te laat (4 hosts) |
| 150 x 3 | 72 tot 77%, 99% 106 tot 134%, 19 tot 59 te laat | 12 tot 13%, 99% 17 tot 23%, 0 tot 1 te laat (11 hosts) |

"Te laat" is een buffer boven 100% (de kaart mist hem). Daarnaast telt de meetlat nu hoe vaak een host
zijn grens niet haalde (die buffer klonk zonder zijn plug-ins): bij 150 x 3 11 tot 51 keer op 1125
buffers, bij kleinere sessies 0 tot 4. De oude versie telde dat niet, maar liet bij 150 x 3 met
wachten per verzoek ook veel plug-ins vallen. Les uit het meten: de meetlat zette de buffers niet op
nul (`render` telt op), dus het controlegetal van 6a en 6b zei niets; de tijden wel.

Een host met meer threads en vooruit rekenen kwamen later (0.36.0 en 0.34.0, zie hieronder).

Losse uitschieters in de zwaarste buffer komen even vaak voor als alles in het geheugen staat
(`MEM=1`): dat is een gewone thread op een drukke Mini, niet de schijf. De audiothread van de motor
draait met realtime-voorrang. Let op: de bestanden staan na het opnemen nog in de cache van het
systeem; een koude harde schijf is trager. Daarom laadt de leesthread 4 s vooruit.

### Stap 7: vooruit rekenen (3-12-2026, app 0.34.0)

Het afspelen (sporen, eigen effecten, plug-ins, groepen, master, klik) rekent niet meer in de callback
van de kaart, maar op een eigen thread (`ohmydaw-render`, `engine/src/engine/anticipate.rs`) met
realtime-voorrang (`plugins/src/rt.rs`: Mach time-constraint op macOS, MMCSS "Pro Audio" op Windows,
SCHED_FIFO op Linux als dat mag). Hij rekent blokken van ongeveer 8 ms (`block_for`: 384 monsters bij
44,1/48 kHz) en houdt 3 blokken plus een kaartbuffer klaar in een ring. Het meeluisteren was al een
eigen pad (ingang naar uitgang, `monitor.rs`) en blijft op de kleine buffer: dat is het "live spoor".
Ook de audiothread van elk plug-in-hostproces krijgt nu realtime-voorrang.

- **Elk monster in de ring draagt zijn plek** (`playback::Meta`: plek, volgende plek, aftellen, lus
  rond, klaar). De callback meldt dus klok, aftellen, lusrondes, de plek voor het scherm en het begin
  van een opname van wat je hoort, niet van wat al klaar is. `rolling` (de ingang mag opnemen) gaat
  pas aan als er geluid van deze start uit de ring kwam.
- **Starten en springen** tellen `starts` op; tot de rekenthread die start verwerkt (`served`) gooit
  de callback weg wat klaarstond. **Stoppen** doet de callback zelf met de fade van 4 ms: meteen, ook
  met een volle ring. Fader, demp, solo en inserts komen via het arrangement en zijn er hooguit de
  vooruit-afstand later (3 blokken plus een buffer, rond 25 ms); automation hangt aan de tijdbalk.
- **Wachtgrens voor plug-ins** (`Mixdown::budget`): tot de uitgang bij het laatst klaargezette monster
  is, min een buffer, maal 0,8 (rond 13 ms in plaats van 60% van 2,7 ms). Na een start (lege ring) vier
  blokken: dan klinkt er nog niets en hosts die net wakker worden zijn trager.
- **De ring leeg midden in het afspelen** telt als `renderLate` in de status (een echt gat).
- `OHMYDAW_NO_ANTICIPATE=1` rekent weer in de callback, met dezelfde code (`Renderer::sync`);
  `OHMYDAW_ANTICIPATE_BLOCK=<n>` voor een andere blokgrootte.
- **Meetlat**: `engine::Simulated` speelt in echte tijd door dezelfde motor met een nagebootste kaart
  (thread met realtime-voorrang die elke buffer op de klok ophaalt): `SIM=ahead|sync [BUF=32]` bij
  `plugin_load` en `orchestra`. `render` (dus `verify:parity`) gaat nu ook door de rekenthread
  (`DIRECT=<buffer>` voor de oude weg).

Klank: `verify:parity` gelijk aan voor stap 7 (ook `DISK=1`); de uitvoer van `render` via de
rekenthread is bit voor bit die van de speler rechtstreeks in vier van de vijf proefprojecten. Het
effectenproject verschilt hooguit 3e-8 (-150 dB): dat doet het ook tussen twee buffergroottes zonder
stap 7 (afronding in een effect). `plugin_load` offline: controlegetal gelijk in alle drie de standen.

Gemeten op een drukke Mini (load 7 tot 13: headless Chrome van andere sessies), AUBandpass, 3 s in
echte tijd, om en om. "Host te laat" is een blok of buffer dat zonder de plug-ins van die host klonk:

| | in de callback (0.33) | vooruit (0.34) |
|---|---|---|
| 32 x 3, buffer 128 | callback mediaan 5%, 0 te laat | callback 0,1%, rekenthread 5% van een blok, 0 te laat |
| 32 x 3, buffer 32 | callback 6%, 99% 22%, 7 keer te laat | callback 0,1%, 0 te laat |
| 128 x 1, buffer 128 | callback 11%, 99% 64%, 68 keer te laat | callback 0,0%, rekenthread 10%, 0 te laat |
| 128 x 1, buffer 32 | callback 14%, zwaarste 177%, 1 gat, 83 keer te laat | 0 gaten, 0 te laat |
| 150 x 3, buffer 128 | callback 13 tot 19%, 13 tot 372 keer te laat | callback 0,1%, rekenthread 12 tot 17%, 0 gaten, 0 te laat (drie keer)* |
| 150 x 3, buffer 32 | callback 18%, zwaarste 241%, 3 gaten, 353 keer te laat | 0 gaten, 0 te laat |
| `orchestra`, 150 sporen EQ+comp, 16 groepen, buffer 32 | callback 27%, zwaarste 51% | callback 0,1%, rekenthread 24% van een blok, 0 gaten |

\* Zonder realtime-voorrang voor de hosts nog 11 tot 56 keer te laat (de hosts moesten met Chrome
concurreren); met voorrang drie ritten op rij 0.

De rekenthread kost evenveel als de callback eerst (een kern; stap 5 verdeelt hem over de kernen),
maar hij mag een blok uitlopen zonder dat je het hoort: de zwaarste blokken waren 130 tot 160% van
een blok zonder één gat.

### Stap 5: rekenen op alle kernen (3-12-2026, app 0.36.0)

De rekenthread van stap 7 heeft een vaste groep werkthreads (`engine/src/pool.rs`, standaard de helft
van de kernen min één, hooguit 7; `OHMYDAW_WORKERS=<n>`), elk met realtime-voorrang. Per blok zet hij
de sporen die los van elkaar kunnen klaar (`TrackPlan::parallel`: geen groep, geen plug-in van anderen,
geen effectvak dat ook bij een ander spoor staat); de werkthreads en hij pakken er om de beurt een
(compare-and-swap op `ticket`: ronde << 32 | volgende spoor, zodat een late werkthread niets van de
volgende ronde pakt) en rekenen het spoor tot na fader en pan in een eigen buffer (`fader_pan` met
`assign`). Daarna telt de gewone lus alle sporen in de vaste volgorde op, dus de mix is bit voor bit die
van één thread (test `met_werkthreads_bit_voor_bit_als_een_thread`: 40 sporen met EQ, compressor,
delay, galm, automation, tape-stand en groepen). Effecten van een parallel spoor gaan via `run_local`
(alleen de eigen vakken, niet het hele rek). Sporen met plug-ins van anderen rekenen al tegelijk in de
hosts en blijven op de rekenthread, net als de groepen en de master. Geen slot, geen allocatie per blok.

De audio-workgroup van macOS (`rt::Group`, `AudioWorkIntervalCreate`, via `dlsym` zodat macOS 10.15
blijft starten) staat sinds app 0.54.0 standaard aan (`OHMYDAW_WORKGROUP=0` zet hem uit). Zie hieronder.

Gemeten (150 sporen met EQ en compressor, 16 groepen, limiter op de master, blok 384):

| | 1 thread | met werkthreads |
|---|---|---|
| offline, mediaan per blok | 22% | 12% (1), 8% (3), 6% (5 werkthreads) |
| in echte tijd (`SIM=ahead`), rekenthread per blok | 21 tot 23%, zwaarste 25% | 6%, zwaarste 8 tot 19% (5) |
| plug-in-sessies (`plugin_load` 150 x 3, 32 x 3) | 9 tot 11%, 3% | gelijk (die sporen rekenen in de hosts) |

### De audio-workgroup van macOS: waarom hij trager was (3-12-2026, app 0.54.0)

Tot 0.54.0 stond de workgroup uit, omdat de rekenthread ermee trager werd. Uitgezocht op de Mini
(`orchestra` 150 sporen met EQ en compressor, 16 groepen, `SIM=ahead`, blok 384 = 8 ms, 5 werkthreads,
load 3 tot 5):

| | rekenthread gemiddeld | zwaarste |
|---|---|---|
| zonder workgroup | 5 tot 6% van een blok | 7 tot 8% |
| workgroup, deadline zoals het was (de ruimte in de ring) | 26 tot 33% | 41 tot 51% |
| workgroup, lid maar geen interval per blok | 30% | 67% |
| workgroup, deadline 8 ms (een blok) | 22% | 35% |
| workgroup, deadline 6, 5, 4, 2 of 1 ms | 6% | 6 tot 9% |

**Oorzaak**: de deadline. `os_workgroup_interval_start` krijgt per blok een begin en een deadline, en
de prestatieregeling van macOS (CLPC) kiest kernen en klok zo dat het werk net voor die deadline af is:
daar is een workgroup voor (zuinig, en de threads samen op dezelfde soort kern). Wij gaven als deadline
`budget`: de tijd tot de ring leeg is, bij drie blokken vooruit al gauw 20 ms, bij een start vier blokken.
Het systeem zag dus ruim de tijd en zette de threads op een lage klok of de zuinige kernen. Niets klonk
fout (0 gaten), maar een zwaarder blok had veel minder ruimte. Zonder interval weet CLPC niets en doet
hij hetzelfde. De drempel ligt tussen 6 en 8 ms: vanaf een heel blok rekent hij langzaam.

De andere verdachten waren het niet: elke thread meldt zich één keer aan (bij het starten, niet per
buffer); een eigen interval (`AudioWorkIntervalCreate`) is de juiste soort, want de rekenthread loopt
in blokken van 8 ms los van de IO-thread van de kaart (de workgroup van het apparaat is voor threads die
per buffer met de callback meelopen); de werkthreads parken tussen de rondes (alleen de rekenthread
wacht kort met spinnen op de laatste sporen); de tijdsplanning van Mach (`period` een blok, `computation`
een half blok) is gelijk zonder en met workgroup.

**Oplossing** (`Pool::begin`): de deadline is hooguit een half blok (`budget.min(period / 2)`), dezelfde
verhouding als de `computation` van de tijdsplanning. Daarmee, om en om gemeten:

| | zonder workgroup | met workgroup (0.54.0) |
|---|---|---|
| `orchestra` 150 sporen, buffer 128 | 5 tot 6%, zwaarste 7 tot 22% | 6%, zwaarste 10 tot 24% |
| `orchestra` 150 sporen, buffer 32 | 5 tot 6%, zwaarste 8 tot 50% | 6%, zwaarste 10 tot 28% |
| idem, alle 12 kernen bezet (12 x `yes`, load 30) | zwaarste 5 tot 6%, 0 gaten | zwaarste 9 tot 10%, 0 gaten |
| `plugin_load` 150 x 3 en 32 x 3, buffer 128 | 2%, 0 keer een host te laat | 2%, 0 keer een host te laat |

Gelijk binnen de ruis, ook onder volle belasting (de realtime-voorrang van Mach houdt de threads daar
al voor). De winst van de workgroup is dus niet snelheid op de Mini maar wat Apple ervoor geeft: het
systeem weet welke threads bij elkaar horen en wanneer ze af moeten zijn (op een laptop zuiniger en
geen threads die op een zuinige kern achterblijven). Het eerste geluid na Play kwam met de workgroup
één buffer van 32 later (0,7 ms).

De "latere start" van eerder was de meetlat: de workgroup maken kost eenmalig ~23 ms (AudioToolbox
laden en het interval maken), bij het starten van de rekenthread, en `Simulated::run` begon meteen. In
de app start de motor lang voor Play. `orchestra` en `plugin_load` wachten nu 100 ms voor ze meten.

**Windows**: MMCSS "Pro Audio" werd al gezet (`AvSetMmThreadCharacteristicsW`), maar zonder
`AvSetMmThreadPriority`: dan krijgt een thread de gewone stand binnen de taak. Nu `AVRT_PRIORITY_HIGH`
voor rekenthread, werkthreads en de audiothread van elke plug-in-host. De test
`rt::tests::rekenthread_krijgt_realtime_voorrang` draait in de CI-job `plugins-windows` en eist dat
MMCSS de thread aanneemt en zijn prioriteit verhoogt (boven THREAD_PRIORITY_HIGHEST). Op de
Windows-runner van GitHub: aangenomen, prioriteit 19 (realtime-band).

### Restpunt van stap 6: een host rekent zijn ketens tegelijk (3-12-2026, app 0.36.0)

Een hostproces heeft helperthreads (`Helpers` in `plugins/src/host.rs`, standaard 1 op een computer met
8 kernen of meer, `OHMYDAW_HOST_THREADS=<n>`), met realtime-voorrang. Een bundel met twee of meer
ketens wordt verdeeld zoals in stap 5 (dezelfde claim op `ticket`); elke keten heeft eigen vakken, dus
eigen plug-ins en geheugen. Controlegetal (`OFFLINE=1`) gelijk met 0, 1 en 3 helpers. Het helpt als er
weinig hosts zijn: 150 x 3 in 2 volle hosts (`OHMYDAW_PER_HOST=256`) van 20% naar 11% van een blok met
3 helpers; met 11 hosts (de standaard, die rekenen al tegelijk) geen verschil.

## Wat er nu misgaat (gemeten in de code)

1. **Alles in het geheugen.** Een take is een `Sample` met `Vec<f32>` per kanaal (`engine/src/arrange.rs`),
   helemaal geladen. Dat is 690 MB per mic per uur. 128 mics van 2 uur is 177 GB. Dat past nergens.
2. **Eén wav voor alle ingangen.** Opnemen schrijft alle scherpe ingangen in één 32-bit-floatbestand
   (`engine.rs`). Een gewone wav houdt op bij 4 GB, en 128 kanalen vullen die in 2,9 minuten. Daarna
   gaat de opname mis. **Dit is het meest dringende**: je verliest opnames.
3. **Grenzen van 64.** `MAX_CHANNELS` (ingangen) en `MAX_MONITORS` (meeluisteren) staan op 64.
4. **Eén thread rekent alles.** De uitgangscallback mengt alle sporen, effecten en groepen achter elkaar
   op één kern (`mix_fx` in `arrange.rs`). De andere kernen van je computer doen niets.
5. **Plug-ins: één rondgang per plug-in per buffer.** Elke insert van anderen is een eigen verzoek naar
   het hostproces (`bridge.rs`, `process`), en dat hostproces rekent ze één voor één. Bij 450 plug-ins
   en een buffer van 2,7 ms passen die wachttijden er nooit in.
6. **Golfvormen in de browser.** `peaksFor` pakt het hele bestand uit in de browser om de golfvorm te
   tekenen. Bij twee uur per spoor kost dat minuten en gigabytes.
7. **De tijdlijn is een `div` per region.** 150 sporen met honderden regions per stuk vragen veel van
   de DOM bij zoomen en scrollen.
8. **Status en meters als JSON.** Elk beeld vraagt de motor via IPC om de status met alle meters. Bij
   150 sporen is dat veel kleine tekst heen en weer.
9. **De interface komt van de server.** Daardoor: herladen tijdens afspelen na een deploy, "Gateway
   Timeout" tijdens een update, scherm en motor van verschillende versies, en niets zonder internet.

## Hoe het wordt

### Motor

- **Opnemen per kanaal.** Elke ingang een eigen bestand (BWF-wav, mono of stereo zoals het spoor),
  geschreven door een eigen schrijfthread met ruime buffers, zoals Pro Tools. Boven 4 GB als RF64,
  zodat een opname nooit ophoudt. Tijdens het opnemen schrijft de motor meteen een **peakbestand**
  (golfvorm op een paar zoomniveaus) naast elk bestand.
- **Afspelen van schijf (streaming).** Alleen korte samples in het geheugen. Regions lezen van schijf
  via een leesthread die een paar seconden vooruit leest in een ringbuffer per spoor. De audiothread
  leest alleen uit het geheugen, nooit van schijf. Bij een sprong of lus wordt het nieuwe stuk vooraf
  ingeladen. Geheugen per spoor wordt een vaste paar MB, wat de lengte ook is.
- **Rekenen op alle kernen.** Een pool van werkthreads op realtime-prioriteit, op macOS in een eigen
  audio-workgroup (niet die van het apparaat: de rekenthread loopt los van de IO-thread) en op Windows via MMCSS. Per buffer een graaf: sporen staan los van
  elkaar en gaan parallel, dan de groepen, dan de master.
- **Vooruit rekenen** (zoals REAPER: anticipative FX). Sporen waar je niet op meeluistert of opneemt,
  rekent de motor een stuk vooruit in grotere blokken. Alleen wat live van een ingang komt, rekent op
  de kleine buffer. Daardoor blijft Low Latency Mode laag, ook met een zware mix eromheen. Voor 100+
  sporen met plug-ins is dit de grootste winst.
- **Plug-ins per keten, niet per plug-in.** Een hele insertketen van een spoor (en liefst van meerdere
  sporen) gaat in één rondgang naar het hostproces. Het hostproces rekent ketens parallel op zijn eigen
  threads. Meer hostprocessen als het druk wordt (bijvoorbeeld per groep plug-ins), zodat één crash
  niet alles stillegt.
- **Geen vaste grenzen van 64.** Ingangen, meeluisteren en sporen schalen met wat de kaart en het
  project hebben.
- **Status en meters via gedeeld geheugen.** Een vaste plek in het geheugen die het scherm leest, in
  plaats van JSON per beeld.

### Scherm

- **De studio zit in de app.** De app laadt de studio uit zijn eigen bestanden en praat met de server
  alleen voor inloggen, projecten in je account, voorkeuren en updates. Werkt zonder internet. Een
  nieuwe versie van het scherm komt mee met een update van de app, zodat scherm en motor altijd bij
  elkaar horen. De versiechecks die we nu overal hebben (`FX_MIN_VERSION` en dergelijke) kunnen dan
  weg.
- **Tijdlijn op een canvas.** Banen, regions, golfvormen, rasterlijnen en de playhead worden getekend,
  niet als HTML. Alleen wat in beeld is (virtualisatie). Golfvormen komen uit de peakbestanden van de
  motor, op het zoomniveau dat past. Spoorkoppen, menu's en vensters blijven React.
- **Meters in één canvas** per venster, uit het gedeelde geheugen.

## Volgorde

Elke stap is los te leveren en wordt gemeten tegen de meetlat. Niets wordt in één grote verbouwing
gedaan.

0. **Meetlat bouwen.** (Af voor de motor, 3-12-2026; de headless test van het scherm nog niet.) Een voorbeeld `orchestra` in `engine/examples`:
   - maakt 128 lange wav's aan;
   - speelt 150 sporen met effecten zonder geluidskaart;
   - meet per buffer de rekentijd, het geheugen en het lezen van schijf.

   Plus een headless test met 150 sporen in het scherm die de beeldtijd meet bij scrollen en zoomen.
   Alle volgende stappen worden met deze cijfers vergeleken.
1. **Opnemen per kanaal, met RF64 en peakbestanden.** (Af, 3-12-2026, app 0.29.0.) Eerst, omdat je nu bij veel ingangen opnames
   kunt verliezen. Ook de grenzen van 64 omhoog.
2. **De studio in de app** (Af, 3-12-2026, app 0.33.0; zie hieronder). Lost de herlaadproblemen op en
   maakt offline werken mogelijk.
3. **Afspelen van schijf.** Geheugen los van de lengte; openen gaat snel omdat niets vooraf geladen
   hoeft te worden.
4. **Golfvormen uit peakbestanden**, ook voor oude takes: die worden één keer op de achtergrond
   uitgerekend.
5. **Rekenen op alle kernen** (graaf en werkthreads). (Af, 3-12-2026, app 0.36.0; de audio-workgroup
   van macOS staat aan sinds 0.54.0, met een deadline van een half blok.)
6. **Plug-ins per keten en meer hostprocessen.** (Af, 3-12-2026: 6a meer hosts 0.30.2, 6b een keten in één
   verzoek 0.31.0, 6c alle hosts tegelijk met één wachtgrens per buffer 0.32.0.)
7. **Vooruit rekenen** voor sporen zonder live ingang. (Af, 3-12-2026, app 0.34.0.)
8. **Tijdlijn en meters op canvas.** (Af, 3-12-2026, app 0.38.0; zie hieronder.)
9. **Status en meters via gedeeld geheugen.** (Af als binair kanaal, 3-12-2026, app 0.40.0; zie hieronder.)

Stappen 3 tot en met 7 vragen elk een nieuwe desktopversie. `verify:parity` en `verify:native` blijven
bij elke stap draaien: geen enkele stap mag de klank veranderen.

## Stap 9 uitgewerkt: status en meters binair (3-12-2026, app 0.40.0)

- **Onderzocht.** Echt gedeeld geheugen tussen de motor en de WebView bestaat niet op alle
  systemen: WKWebView (macOS) en WebKitGTK (Linux) hebben er geen API voor; alleen WebView2 op
  Windows kent `CoreWebView2SharedBuffer`. Een SharedArrayBuffer vraagt cross-origin isolation en
  kan toch niet door Rust beschreven worden. Wat in Tauri 2 overal werkt: een commando dat ruwe
  bytes teruggeeft (`tauri::ipc::Response`, zoals de golfvormen al doen); het scherm krijgt een
  ArrayBuffer zonder JSON ertussen.
- **Gebouwd.** De motor had de "vaste plek" al: atomics per ingang, per spoor en de master. Het
  commando `engine_status_bin` (`src-tauri/src/statusbin.rs`, de motor zelf is niet veranderd)
  zet die in een vaste indeling van 112 bytes kop plus 32-bit floats per ingang, per spoor (L, R)
  en de master; de tabel staat bovenin dat bestand. Het scherm leest hem met een DataView
  (`src/lib/statusBin.ts`, `readStatus` in de poll van `watchEngine`).
- **Oude apps en de browser.** Kent de app het commando niet ("not found"), dan één keer proberen
  en daarna voorgoed `engine_status` als JSON. De browser heeft geen motor en verandert niet.
- **Controle.** Rust-test `indeling_zoals_beschreven` (src-tauri) en `scripts/verify-statusbin.ts`
  (in `pnpm verify:native`, dus in CI) bouwen dezelfde waarden volgens de tabel en lezen ze terug.
  Headless: `.qa-out/site/statusbin.mjs` (nagebootste Tauri: binair zonder JSON-verzoeken, en
  terugval bij een oude app; de meter van een scherp spoor toont de piek).
- **Gemeten** (128 ingangen, 150 sporen, node): 1,8 kB in plaats van 8,9 kB per beeld, lezen 2 µs
  in plaats van 38 µs `JSON.parse`, en aan de Rust-kant geen serde_json meer. Het verzoek zelf
  (de IPC-rondgang) blijft één per beeld.
- **Nog niet.** De meters zelf in één canvas per venster (ze zijn nog HTML met één gedeelde
  beeldlus, stap 8), en een duwkanaal (`tauri::ipc::Channel`) zodat het scherm niet hoeft te vragen.

## Stap 8 uitgewerkt: tijdlijn en meters op canvas (3-12-2026, app 0.38.0)

- **Een canvas per baan** (`LaneCanvas.tsx`): regions (kader, naambalk, golfvorm, fades, volumelijn
  van een gekozen region, het dB-getal), drumblokken (patroon) en het overzicht van een groep worden
  getekend. Het canvas is zo breed als wat je ziet (`.lanecv`, sticky op `--hdl`, zoals de baan van
  Always recording) en tekent alleen banen die in beeld zijn (IntersectionObserver op `.edit`) en
  alleen de stukken in beeld. Scrollen tekent opnieuw in één requestAnimationFrame.
- **Klikken blijft HTML, maar kaal.** RegionClip en DrumClipView hebben een stand `canvas`: dan
  alleen een doorzichtig klikvlak (`.clip.cv`) met dezelfde zones, cursor, title en menu's. Randjes
  en de volumelijn alleen bij aanwijzen. Klikvlakken alleen voor stukken binnen ruim een half scherm
  van het beeld (en voor gekozen stukken altijd). **Tijdens slepen tekent een stuk zichzelf** zoals
  vroeger en meldt dat via `useLaneDrag`; het canvas slaat het dan over. Meeschuivende stukken
  (`follow`) tekent het canvas verschoven. Alle bestaande tests blijven dus werken op `.clip.rg`.
- **Golfvormen**: per stuk take een cache (`peaksOf`, hoogstens 6000 stukken). Bij een andere
  resolutie (zoomen) tekent het canvas de oude uitgerekt en haalt de juiste 120 ms later op, zodat
  glijdend zoomen niet per beeld honderden verzoeken aan de motor doet.
- **Meters**: alle `MeterFader`s in één beeldlus (`onMeterFrame`), buiten beeld rekenen ze door maar
  schrijven niets, en ze schrijven alleen wat veranderd is. De meters zelf zijn nog HTML; één canvas
  per venster komt met stap 9 (dan hoeft ook de status niet meer als JSON).
- **Nog HTML**: spoorkoppen (zoals gepland), takebanen (open je per spoor), automation, de lusbalk
  en MIDI-blokken. Staand bewerken (`VerticalEdit`) is ongewijzigd.

Gemeten met `.qa-out/site/heavyregions.mjs` (productiebuild van de statische studio, 150 sporen,
Mini met load 6 tot 9 door een andere sessie, browser zonder motor; zwaarste beeld):

| | 0.36 (HTML) | 0.38 (canvas) |
|---|---|---|
| 1500 regions: zoomen | 733 ms, 62 beelden boven 20 ms | 50 ms |
| 1500 regions: spoor kiezen | 700 ms | 100 ms |
| 1500 regions: afspelen | 4 beelden per seconde (mediaan 217 ms) | 60 per seconde |
| 9000 regions: openen | na 10 minuten nog niet open | 4 s |
| 9000 regions: scrollen | | 60 per seconde, zwaarste 17 ms |
| 9000 regions: zoomen | | mediaan 17 ms, zwaarste 33 tot 50 ms |
| 9000 regions: spoor kiezen | | mediaan 17 ms, zwaarste 100 tot 133 ms |
| 9000 regions: afspelen | | mediaan 17 ms (zonder de gedeelde meterlus 33 ms) |
| DOM-elementen bij openen | 28.600 (1500 regions) | 10.000 (9000 regions) |

Spoor kiezen kost nu vooral het Edit-venster zelf (150 spoorkoppen); dat was met lege sporen ook al
66 tot 100 ms. Daarvoor zou de sporenlijst zelf virtueel moeten worden.

## Stap 2 uitgewerkt: de studio in de app

- **Bouw.** De studioroutes (`/studio`, `/studio/[id]`, `/studio/local/[id]`, `/studio/mixer`) worden
  een statische build in `src-tauri` (`frontendDist` naar een map in plaats van `https://ohmydaw.com`).
  De site blijft Next op de server.
- **Wat nu op de server draait en anders moet:**
  - server actions in `studio/actions.ts` en `login/actions.ts` worden API-routes;
  - pagina's die op de server data ophalen (Projects, een project met account) halen het op de client
    op;
  - projectmappen en de motor werken al zonder server.
- **Inloggen.** Inloggen loopt in de app al via de systeembrowser (`/login/app`, `appLogin.ts`). In
  plaats van een cookie op ohmydaw.com krijgt de app dan een token. Dat token komt in de sleutelhanger
  van het systeem en gaat als `Authorization`-header mee naar `/api/...` op ohmydaw.com. Daarbij horen
  CORS-regels alleen voor de app (`tauri://localhost` en `http://tauri.localhost` op Windows).
- **Zonder internet.** Projectmappen openen, opnemen, mixen en exporteren werken gewoon. Projecten in
  je account en voorkeuren worden bijgewerkt zodra er weer verbinding is.
- **Updates.** Het scherm wordt bijgewerkt met de app via de bestaande updater. `NewVersion.tsx`
  verdwijnt in de app; de site houdt het.
- **Overgang zonder breuk.** Apps tot en met de laatste versie van vóór deze stap laden nog van
  ohmydaw.com, en die blijft de studio serveren. De nieuwe app gebruikt zijn eigen bestanden. Na een
  paar maanden kan de studio van de server af, met een scherm "download de nieuwe versie" voor wie nog
  een oude app heeft.
- **Ontwikkelen.** `pnpm desktop` blijft de dev-server op :4027 laden (`devUrl`), dus snel werken met
  HMR blijft. Headless testen op mini.ohmydaw.com blijft ook werken.

### Zo is het gebouwd (3-12-2026, app 0.33.0)

- **Eén set componenten, twee bouwsels.** `pnpm build` blijft de server (site, API, en de studio voor
  apps tot en met 0.32 en voor dev/mini). `node scripts/build-studio.mjs` maakt `.studio-out/`: Next met
  `output: "export"`, `pageExtensions: ["studio.tsx"]` (alleen `*.studio.tsx` telt dan als pagina of
  layout), eigen `distDir` (raakt `.next` van de dev-server niet) en `NEXT_PUBLIC_STUDIO_STATIC=1`.
  `src-tauri/tauri.conf.json`: `frontendDist: "../.studio-out"`, `beforeBuildCommand` bouwt hem.
- **Adressen.** De export kent geen pagina per id: `/studio/project?id=` en `/studio/local?id=`
  (`src/lib/studioHref.ts`); `/studio/file?path=` en `/studio/mixer` bestaan al zo. De pagina's halen hun
  data zelf op (`StaticStudio.tsx`: `/api/account`, `/api/projects`, `/api/songs/[id]`, `/api/takes`).
- **Server actions zijn API-routes**: `/api/auth/{login,signup,logout,forgot,reset}`, `/api/account`
  (GET wie, DELETE account weg), `POST /api/projects`, `/api/projects/adopt`, `DELETE /api/songs/[id]`.
  Client-code praat via `api()` in `src/lib/api.ts`: op de site een gewone fetch, in de app naar
  ohmydaw.com met `Authorization: Bearer`.
- **Token.** `currentUser` leest de Authorization-header, anders de cookie. Inloggen in de app vraagt
  `token: true` (ook `/api/auth/app` na de browserkoppeling) en bewaart het via `auth_token_set`
  (`src-tauri/src/auth.rs`): een bestand met 0600 in de map van de app, nog niet de sleutelhanger (zonder
  Developer ID vraagt macOS na elke update opnieuw om toestemming). `src/proxy.ts` zet CORS voor
  `tauri://localhost`, `http://tauri.localhost` en localhost (tests), zonder credentials.
- **Verhuizen van de opslag.** Opslag hoort bij een adres; de oude app gebruikte https://ohmydaw.com.
  De nieuwe opent één keer een verborgen venster `carry` op `/carry` (`src/lib/carry.ts`) dat
  localStorage, IndexedDB `makemusic` (projects, takemeta, takes in stukken van 2 MB) en een token
  stuurt. Wat de nieuwe versie al had wint. Zonder internet na 15 s door, volgende start opnieuw.
- **Links naar buiten** (devlog, Discord, broncode) opent de app in de systeembrowser (`StaticShell`).
- **Testen**: `node scripts/build-studio.mjs && node scripts/serve-studio.mjs` (poort 4097, terugval
  zoals Tauri), dan `.qa-out/site/static-studio.mjs <token>` (tegen mini), `.qa-out/site/carry.mjs`
  (verhuizing met nagebootste Tauri) en `.qa-out/site/server-studio.mjs` (servervariant, cookie).
- **Nog niet**: offline wachtrij voor projecten van je account (nu: melding, mapprojecten werken
  gewoon), de studio van de server halen (pas als bijna niemand nog een app van voor 0.33 heeft).
