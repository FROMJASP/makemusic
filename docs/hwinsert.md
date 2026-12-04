# Hardware-insert

Een apparaat buiten de computer (een compressor, een galm, een gitaarversterker met reamp) als insert, zoals de
I/O-plug-in van Logic en de hardware-insert van Pro Tools. Stap 8 na `docs/gaten.md`, app 0.198.0.

## Gebruik

Insertmenu > Hardware insert (alleen in de app). In het venster:

- **Out**: de uitgang van de kaart waar het spoor naartoe gaat (stereo een paar: 1-2, 3-4).
- **In**: de ingang waar het apparaat terugkomt.
- **Stereo**: aan is een paar, uit is één kanaal (het geluid komt dan op beide kanten terug).
- **Ping**: stuurt een tik (halve sterkte) de uitgang uit en luistert een halve seconde op de ingang. De tijd tot de
  sterkste piek is de rondgang; die komt in **Latency** (ms). Terug onder -54 dBFS is "No signal" (de oude waarde blijft),
  onder -34 dBFS "Weak signal" (wel gezet, maar controleer de kabels).
- **Send** en **Return**: niveau naar en van het apparaat in dB, te automatiseren.

Opnieuw pingen na een andere buffer, samplerate of kaart: de rondgang verandert dan.

## Hoe het rekent

De motor rekent vooruit (blokken op de rekenthread, docs/zware-sessies.md stap 7), dus wat een insert in een blok
stuurt klinkt pas later in de uitgang. Daarom:

1. De rekenthread geeft elk monster een **volgnummer** (`Renderer.seq`, per monster één verder; een nieuwe renderer
   begint op een nieuw bereik via `fresh_base`). Het volgnummer gaat mee in de ring naar de uitgang (`Feed.seqs`).
2. De insert schrijft wat hij stuurt in een ring onder dat volgnummer (`Bank::send`).
3. De uitgang (`Bank::output`) zet bij elk uitgangsmonster het gestuurde op de gekozen uitgang en onthoudt welk
   volgnummer bij welk uitgangsmonster hoorde (geschiedenis `hist_o`/`hist_s`).
4. De ingang (`Bank::input`) weet welk uitgangsmonster bij een ingangsmonster hoort: één keer verankerd op de
   tijdstempels van de driver (of zonder tijdstempels op de tellers), daarna doortellen; meer dan twee buffers ernaast
   is opnieuw verankeren. Ingangsmonster i hoort bij uitgangsmonster `o = i - k`; wat binnenkomt is het antwoord op wat
   `rt` monsters eerder uitging, dus het gaat onder het volgnummer van `o - rt` in de terugring.
5. De insert leest het antwoord `delay` volgnummers terug (`delay_for`: rondgang plus vier blokken plus drie
   uitgangsbuffers plus speling) en meldt `delay` als zijn latentie: PDC zet de rest van het project zoveel later, net
   als bij een plug-in van anderen. Na een sprong zijn de eerste `delay` monsters stil (er is nog niets terug).

Alles is lock-vrij (atomics, seqlock per vak); geen allocatie in de callbacks (de ringen worden bij het laden gemaakt).
Hooguit `MAX_HW` (8) hardware-inserts tegelijk; twee inserts op dezelfde uitgang delen een vak.

## Export, freeze en REGION FX

Offline is er geen kaart: de export, freeze en bounce laten het geluid **ongemoeid**, even ver vertraagd als live, zodat
alles op zijn plek blijft. Wie het apparaat in de mix wil: bounce in place in realtime volgt later, of neem het
terugkomende signaal op een spoor op. Op een region kan hij niet (REGION FX rekent offline). Geen presets.

## Grenzen

- In- en uitgang op twee verschillende kaarten lopen op den duur uit elkaar (geen gedeelde klok); de anker-controle
  herstelt na twee buffers, met een tik. Gebruik één kaart.
- Een spoor met een hardware-insert rekent niet op een werkthread (`parallel` uit), omdat de volgorde van sturen per
  volgnummer vast moet liggen.
- In de browser gaat het geluid erlangs (geen nieuwe geluidsfuncties in de browser).

## Testen

- `cargo test -p ohmydaw-engine hwinsert:: fx::tests::hardware_insert_live_en_offline`: ping vindt 0, 37, 300 en 1000
  monsters rondgang, heen en terug op volgnummer, niet gespeeld komt niet terug, live en offline gelijk op hun plek.
- `scripts/verify-hwinsert.ts` (in `verify:theory`): kanalen, oordeel van de meting, milliseconden, de spec.
- `.qa-out/site/hwinsert.mjs` (`DEVLOG=1`): menu, venster, Ping met een nagebootste motor, de motor krijgt de insert.
