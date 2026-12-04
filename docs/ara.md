# ARA 2

Stand: 4-12-2026. Coördinator (namens Jasper, ARA 2 was al goedgekeurd): "ARA 2, zodat Melodyne, RX Spectral en VocAlign
als ARA-plug-in in een region werken. Plan eerst. Bouw daarna stap voor stap: eerst de host-kant met een test-plug-in uit de
SDK (ARATestPlugIn), dan de koppeling aan regions in het scherm."

## Wat ARA is

ARA (Audio Random Access, Celemony) laat een plug-in het hele geluid van een region zien in plaats van een buffer per keer.
De host beschrijft een **document**: audiobronnen (bestanden), daarop **audio modifications** (wat de plug-in eraan
verandert) en **playback regions** (waar dat stuk op de tijdlijn klinkt), plus de muzikale context (tempo, maatsoort,
akkoorden). De plug-in mag op elk moment en vanaf elke thread monsters uit een bron lezen (analyse), en bij het afspelen
rekent hij zelf het geluid van zijn regions uit de bron (de **playback renderer**), op de plek die de host per buffer meldt.
Melodyne, RX Spectral Editing, VocAlign/Revoice, SpectraLayers en Auto-Tune werken zo.

## SDK en licentie

- **Celemony ARA SDK 2.3** (github.com/Celemony/ARA_SDK, juni 2026): `ARA_API` (de C-headers, `ARAInterface.h`),
  `ARA_Library` (C++-hulp), `ARA_Examples` (MiniHost, TestHost, TestPlugIn). Alles onder **Apache 2.0**, verenigbaar met
  onze AGPL (zoals de Signalsmith- en Link-delen; vermelden in `THIRD-PARTY-LICENSES.md` met NOTICE).
- Wij gebruiken alleen `ARA_API`: de C-interface, met de hand naar Rust overgezet (`plugins/src/ara/api.rs`, alleen de
  structs en tabellen die een host nodig heeft). Geen C++ in de app, geen build-afhankelijkheid op de SDK.
- **Companion APIs**: ARA zit altijd op een plug-informaat.
  - **CLAP**: `ARACLAP.h`, factory `org.ara-audio.ara.factory/2` via `clap_plugin_entry.get_factory`, instantie via
    extensie `org.ara-audio.ara.pluginextension/2`; kenmerken `ara:supported`/`ara:required`. Nieuw sinds 2.2/2.3; nog
    weinig commerciële plug-ins, maar de test-plug-in kan het en het past het makkelijkst in onze host.
  - **VST3**: `ARAVST3.h`: klasse met categorie `ARA Main Factory Class` in de `IPluginFactory`, `IMainFactory::getFactory`,
    `IPlugInEntryPoint2::bindToDocumentControllerWithRoles` op de component. **Melodyne, RX, VocAlign op Windows.**
  - **AU**: `ARAAudioUnit.h`: property `kAudioUnitProperty_ARAFactory` en `kAudioUnitProperty_ARAPlugInExtensionBindingWithRoles`.
    **Melodyne op de Mac** (Logic gebruikt AU).
- AUv3 met ARA (via IPC) laten we liggen.

## Welke vorm in de studio

Zoals Logic, Cubase, Pro Tools en REAPER: een ARA-plug-in staat als **eerste insert van een spoor** en ziet alle regions van
dat spoor. Elke region wordt een playback region; de plug-in maakt het geluid van die regions (vervangt ze), de rest van de
keten (inserts erna, fader, sends) blijft gewoon. Een ARA-plug-in die niet bovenaan staat of op een groep/master: zonder ARA
(gewone effect-plug-in), met een melding.

- **Document per spoor** (versie 1): elk ARA-insert heeft zijn eigen document controller met de bronnen en regions van zijn
  spoor. Melodyne's multitrack-weergave (meer sporen in één venster) vraagt één document voor het hele project per plug-in:
  later (zie "Nog niet").
- **Bronnen**: elke take die een region van het spoor gebruikt is één audiobron (`persistentID` = take-id, zodat een archief
  na herladen weer klopt). De hostproces leest het geluid zelf uit een bestand: takes in een projectmap hebben al een pad;
  takes die alleen in de motor staan schrijft de motor één keer als float-wav naar `<app cache>/ara/<take>.wav` (zoals de
  stretch-cache). Het hostproces mapt dat bestand (memmap) en beantwoordt `readAudioSamples` vanaf elke thread.
- **Regions**: per region een audio modification (één per region, zodat bewerkingen per region blijven, zoals Logic) en een
  playback region: `startInPlaybackTime` (seconden op de tijdlijn, via de tempokaart), `durationInPlaybackTime`,
  `startInModificationTime` (= `offset`), `durationInModificationTime`. Gedempte regions doen niet mee. Fades, clip gain en
  region-volume vallen in versie 1 weg bij ARA-sporen, want de plug-in levert het geluid zelf. Elastic en tape-stand: uit bij ARA-sporen (de plug-in doet de tijd zelf).
- **Muzikale context**: tempo-kaart (`kARAContentTypeTempoEntries`) en maatsoorten (`kARAContentTypeBarSignatures`) via de
  content-reader van de host, uit `TimeMap`; akkoorden en toonsoort (`kARAContentTypeSheetChords`, `KeySignatures`) uit
  delen en het Key-paneel.
- **Bewerken**: elke wijziging van de regions of takes van het spoor stuurt het scherm als nieuw model; het hostproces doet
  `beginEditing`, de verschillen (nieuw, veranderd, weg), `endEditing`. Volgorde van weghalen volgens de spec (regions voor
  modifications voor bronnen).
- **Opslaan**: het ARA-archief (`storeObjectsToArchive`) als base64 in het effect (`Effect.ara`), naast de gewone toestand;
  bij laden `restoreObjectsFromArchive` met dezelfde persistent-id's. Freeze en bounce werken zoals bij elk insert.
- **Afspelen**: ARA rendert op de plek die de host meldt. Onze plug-ins krijgen nu **geen transport**: `shm.rs` krijgt per
  verzoek de plek op de tijdlijn (monster, seconde) en of het transport loopt; CLAP via `clap_event_transport`, VST3 via
  `ProcessContext`, AU via de host-callbacks (beat, transport state). Dat is ook goed voor gewone plug-ins (delays die op
  tempo lopen). Export (`BounceJob`, offline) meldt dezelfde plekken.
- **Vertraging**: ARA-renderers melden latency zoals elk insert; PDC werkt al.
- **Venster**: klik op het insert opent het venster van de plug-in (EditorView-rol); een region selecteren in de studio
  meldt de selectie (`notifySelection`) zodat Melodyne die region toont.
- **Scherm**: scanner leest de ARA-kenmerken (CLAP `ara:supported`, VST3 klassecategorie, AU property) in `PluginInfo.ara`;
  de plug-in-kiezer toont een ARA-label; het regionmenu krijgt "Edit in <plug-in>" (zet de plug-in als eerste insert als hij
  er nog niet staat, en opent het venster op die region).

## Waar in de code

| Plek | Wat |
|---|---|
| `plugins/src/ara/api.rs` | ARA 2 C-API in Rust (alleen host-kant): factory, document controller, host-interfaces, plug-in extension |
| `plugins/src/ara/doc.rs` | het document in het hostproces: model bijwerken, audio lezen (memmap), content reader, archief |
| `plugins/src/host.rs` | CLAP: ARA-factory en binding; later VST3 (`vst3host.rs`) en AU (`auhost.rs`) |
| `plugins/src/proto.rs` | `AraModel` (bronnen, regions, tempo), `AraArchive`, antwoorden |
| `plugins/src/shm.rs` | transport per verzoek (VERSION ophogen) |
| `engine/` | ARA-sporen: regions niet zelf mengen maar de keten laten renderen; float-wav van takes; transport doorgeven |
| `src/lib/ara.ts` | model uit een spoor (regions, takes, tempokaart), in `verify:theory` |

## Testen

- **ARATestPlugIn** uit de SDK, gebouwd als CLAP op de Mini (zonder Xcode: de CMake-controle op Xcode uitgezet en
  `CMAKE_OSX_SYSROOT` op de command line tools; recept in `plugins/ci/ara-testplugin.sh`). Die plug-in analyseert (nep),
  controleert streng of de host de spec volgt (logt elke fout, stopt bij een assert) en speelt de bron ongewijzigd af.
  Dus: wat hij rendert moet precies de bron op de plek van de region zijn. `cargo run -p ohmydaw-plugins --example ara`:
  document met twee bronnen en drie regions, analyse en noten lezen, renderen op een paar plekken (ook over een regiongrens
  en in een lus), monster voor monster tegen de bron; model wijzigen en opnieuw; archief opslaan en terugzetten in een
  nieuw document.
- In de motor: `verify:parity`-variant `ara` met de test-plug-in (export tegen afspelen) als de plug-in gebouwd is.
- Headless: een nagebootste motor die het ARA-model ontvangt (`.qa-out/site/ara.mjs`): regions verplaatsen stuurt een
  nieuw model, archief komt in het project.
- **Wat Jasper zelf moet testen** (staat niet op de Mini): Melodyne (AU op de Mac, VST3 op Windows): region openen, noten
  zien, een noot verschuiven, afspelen, project opslaan en herladen (bewerking nog daar), exporteren. Daarna RX Spectral
  Editing en VocAlign op dezelfde manier. Graag met een kort filmpje bij elke fout.

## Stappen

1. **API en host-kern** (CLAP, test-plug-in): `api.rs`, `doc.rs`, example `ara` slaagt. **Gebouwd** (4-12-2026):
   factory via `clap_factory`, document met bronnen (wav via memmap, PCM 16/24/32 en float), per region een modification
   en playback region, tempo- en maatsoortreader, binding (`bind_clap`) en `attach`, model bijwerken, analyse en noten
   lezen, archief bewaren en terugzetten. Renderen monster voor monster gelijk aan de bron, ook na verplaatsen en
   weghalen. Geleerd: (a) regions toevoegen of weghalen mag alleen als de plug-in niet rendert (CLAP gedeactiveerd), dus
   een modelwijziging deactiveert de plug-in even; (b) de test-plug-in begint mono en moet via CLAP
   `configurable-audio-ports` op stereo (`clap_configure_ports`), anders klinkt een stereo-take als mono-som; (c) de
   structs zijn op x86 per byte gepakt (`ara!`), maten nagemeten met clang in `api.rs`-test.
2. **Transport naar plug-ins** (shm, CLAP/VST3/AU, export). **Gebouwd** (4-12-2026): `Shm::set_transport` (VERSION 8,
   kop bytes 28 tot 60: seconde, kwartnoot, tempo, maatsoort, speelt), `Player::tell_transport` per stuk buffer vóór
   `mix_fx` (dus ook export en bounce), stilstand via `set_stopped`. CLAP: `clap_event_transport`; VST3: `ProcessContext`
   (projectTimeSamples, projectTimeMusic, tempo, maatsoort, kPlaying); AU: `HostCallbackInfo` (beat en tempo, maatsoort,
   transportstand met currentSampleInTimeLine). Eén transport per host, op de plek van de buffer; een spoor dat door PDC
   eerder leest krijgt dezelfde plek (later per vak als dat nodig blijkt). Test: `transport_gaat_naar_de_andere_kant`.
3. **Motor en scherm**: `PluginInfo.ara`, ARA als eerste insert, model sturen bij wijzigingen, archief in het project,
   regionmenu "Edit in", selectie melden. **Gebouwd** (app 0.151.0, ARA 2): hostproces `Command::Load { ara }` bindt vóór
   activate (`bind_ara` in host.rs), `AraUpdate` haalt de processor van de audiothread, deactiveert, werkt bij en start
   weer (`App::ara_update`), `AraStore`/`AraSelect`; een ARA-wijziging van de plug-in (Melodyne-bewerking) wordt `Dirty`.
   Motor: `PluginRef.ara` (AraLoad), `engine/src/ara.rs` vult de bronpaden in (`with_paths`: schijftake zijn eigen
   bestand, geheugentake één keer als float-wav in `<tmp>/ohmydaw-ara/`), in `set_arrangement` en `BounceJob`; FxBuilder
   werkt het model bij als het verschilt (`ara_update`); commando's `engine_ara_archive`, `engine_ara_select`. Scherm:
   `src/lib/ara.ts` (`araFeature`, `araInsert`, `araModel`), `PluginRef.ara`, `Effect.ara.archive`; nativeSpec geeft een
   ARA-spoor geen eigen regions en zet het model op het eerste insert (`fxAra`); de kiezer zet een ARA-plug-in vooraan en
   toont een ARA-label; regionmenu "Edit in <plug-in>" (`araItems`, `editInAra`: venster open, region getoond);
   `pluginPlan` telt de regions van een ARA-spoor mee, dus in stilstand krijgt de plug-in een verschoven region meteen;
   Dirty haalt ook het archief op (`fetchPluginState`). Testen: `verify-ara.ts`, `--example ara` (motor: export en afspelen
   en na verplaatsen, binnen 1e-8 van de bron), `-p ohmydaw-plugins --example ara_bridge` (hostproces),
   `.qa-out/site/ara.mjs`. VST3 en AU (Melodyne) nog niet: stap 4.
4. **VST3 en AU** (Melodyne): bindings, scan; proef met de test-plug-in als VST3 als de VST3-SDK te bouwen is, anders Jasper.
   **Gebouwd** (app 0.153.0; 0.151 en 0.152 hadden geen desktop-build): VST3 (`vst3host.rs`): de klasse "ARA Main Factory Class" (`IMainFactory::getFactory`, de
   fabriek met de naam van de plug-in), binden met `IPlugInEntryPoint2` op het component direct na `initialize`;
   renderen uit en aan met `setProcessing`/`setActive` (`set_rendering`); de scan zet `ara:supported` als de module een
   ARA-fabriek heeft. AU (`auhost.rs`): properties `AraF` (fabriek) en `AraE` (binding), vóór `AudioUnitInitialize`;
   renderen uit en aan met `AudioUnitUninitialize`/`Initialize`; de scan opent alleen AU's van bekende ARA-makers even
   (`ARA_MAKERS`, `has_ara`). Het document heet nu `ara::Bound` en is voor alle drie gelijk (`App::ara_of`). Testen: de
   test-plug-in als CLAP, VST3 en AU door het echte hostproces (`ara_bridge -- <.clap|.vst3|.component>`), alle drie
   monster voor monster gelijk; de AU via `OHMYDAW_AU_REGISTER` (het hostproces registreert de bundel bij zichzelf,
   want de registrar op de Mini ziet AU's in de gebruikersmap niet). `plugins/ci/ara-testplugin.sh` bouwt nu alle drie.

### Wat Jasper zelf moet testen (Melodyne staat niet op de Mini)

Op de Mac met Melodyne (AU) en op Windows met Melodyne (VST3), elk met een opname van een paar maten zang:
1. Setup > Plug-ins zoeken: Melodyne heeft het label ARA in de plug-in-kiezer.
2. Rechtsklik op een region > "Edit in Melodyne": Melodyne staat als eerste insert, zijn venster opent op die region en
   toont de noten (de analyse kan een paar seconden duren).
3. Afspelen: je hoort de zang (via Melodyne), op de goede plek, ook na een sprong met de cursor en in een lus.
4. Een noot verschuiven in Melodyne, afspelen: je hoort de verschoven noot.
5. De region verschuiven in OhMyDAW: Melodyne volgt (de noten op de nieuwe plek).
6. Project opslaan, de app sluiten en weer openen: de verschoven noot is er nog.
7. Exporteren (Mix): de export klinkt zoals het afspelen.
8. Daarna hetzelfde met RX Spectral Editing en VocAlign als die er zijn.
Bij een fout graag een kort filmpje en de tekst onder Setup > Plug-ins (fouten per plug-in).

## Nog niet

Eén document voor het hele project (Melodyne multitrack), ARA als region-effect (Studio One), fades en clip gain vóór de
plug-in, AUv3, ARA op Linux (formaat CLAP zou kunnen), het ARA-audiofile-chunk (analyse in het bestand meegeven).
