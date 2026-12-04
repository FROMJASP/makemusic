# Third-party licenses

OhMyDAW is licensed under AGPL-3.0-or-later (see `LICENSE`). Some parts follow
or use code from others under these licenses.

## Own work, no third-party code

The loudness meter (`engine/src/loudness.rs`, `src/lib/loudness.ts`) and the voice
effects (de-esser, gate, noise reduction: `engine/src/fx/voice.rs`,
`src/lib/voiceFx.ts`) are written for OhMyDAW. The K-weighting filter of the
meter uses the published filter parameters of ITU-R BS.1770-4; the tests follow
the test signals described in EBU Tech 3341. No code from other projects.

## alphaTab (Guitar Pro files)

Reading Guitar Pro files (GP3 to GP8) and writing GP7 (`src/lib/notation/gp.ts`, `docs/notatie.md`) uses alphaTab
1.9.0 (`@coderline/alphatab`), Copyright (c) Daniel Kuschny and Contributors, under the Mozilla Public License 2.0
(https://mozilla.org/MPL/2.0/). It is used unchanged, as a separate file loaded only when such a file is opened or
saved; its source is at https://github.com/CoderLine/alphaTab. OhMyDAW uses only its file importer and exporter, not
its renderer or player, so no score is drawn by alphaTab.

## Bravura (notation font)

The score editor (`src/components/studio/ScoreEditor.tsx`, `docs/notatie.md`) draws its music symbols with
Bravura (`public/fonts/bravura.woff2`), Copyright (c) 2019, Steinberg Media Technologies GmbH, with Reserved Font
Name "Bravura", under the SIL Open Font License 1.1 (full text in `public/fonts/bravura-OFL.txt`). The font is
included unchanged. The layout and spelling code is written for OhMyDAW.

## DAWproject and fflate

Import and export of `.dawproject` files (`src/lib/dawproject.ts`, `docs/dawproject.md`) follow
the open DAWproject format by Bitwig (github.com/bitwig/dawproject, MIT License, Copyright (c)
2020 Bitwig). The reader and writer are written for OhMyDAW; no code or schema files from that
repository are included. Reading the zip uses `fflate` (MIT License, Copyright (c) 2023 Arjun
Barrett).

## Tiptap, ProseMirror and emoji data (Notes panel)

The text editor of the Notes panel (`src/components/studio/NotesEditor.tsx`, `docs/notes.md`) uses
Tiptap 3 (`@tiptap/react`, `@tiptap/core`, `@tiptap/pm`, `@tiptap/starter-kit`,
`@tiptap/extension-list`, `@tiptap/extensions`, `@tiptap/suggestion`; MIT License, Copyright (c)
2025 Tiptap GmbH) on ProseMirror by Marijn Haverbeke and others (`prosemirror-*`, MIT License,
Copyright (C) 2015-2017 by Marijn Haverbeke <marijn@haverbeke.berlin> and others).

The emoji list (`src/lib/emojiData.ts`, made by `scripts/emoji-data.mjs`) is derived from
`unicode-emoji-json` 0.9.0 (MIT License, Copyright (c) 2019 Mu-An Chiou), which is based on the
Unicode emoji data files (Unicode License v3, Copyright (c) 1991-2024 Unicode, Inc.), and from the
keywords of `emojilib` 4.0.3 (MIT License, Copyright (c) 2014 Mu-An Chiou). The emoji picker itself
is written for OhMyDAW; the emoji are drawn by the emoji font of your system.

## LAME (MP3 export)

MP3 export uses `@breezystack/lamejs`, a JavaScript port of the LAME MP3 encoder,
licensed under the GNU Lesser General Public License v3.0 (LGPL-3.0). It is loaded
as a separate module only when you export MP3. The WAV, AIFF and FLAC writers and
the sample rate converter of the export (`src/lib/audioOut.ts`) are written for
OhMyDAW.

## Chromium (Blink Web Audio)

The built-in effects in the audio engine (`engine/src/fx/`) follow the
algorithms of the Web Audio implementation in Chromium, so the app sounds the
same as the export: the biquad filter coefficients (`biquad.cc`, also the notch of the
EQ with eight bands), the dynamics
compressor (`dynamics_compressor.cc`), the delay line (`delay.cc`) and the
convolver normalization (`reverb.cc`), all in
`third_party/blink/renderer/platform/audio/`.

```
Copyright (C) 2010 Google Inc. All rights reserved.
Copyright (C) 2011 Google Inc. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

1.  Redistributions of source code must retain the above copyright
    notice, this list of conditions and the following disclaimer.
2.  Redistributions in binary form must reproduce the above copyright
    notice, this list of conditions and the following disclaimer in the
    documentation and/or other materials provided with the distribution.
3.  Neither the name of Apple Computer, Inc. ("Apple") nor the names of
    its contributors may be used to endorse or promote products derived
    from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY APPLE AND ITS CONTRIBUTORS "AS IS" AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL APPLE OR ITS CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF
THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## Signalsmith Stretch and Signalsmith Linear

Time-stretch and pitch-shift of elastic regions (`stretch/`, see `docs/stretch.md`)
use Signalsmith Stretch 1.3.1 and the Signalsmith Linear FFT/STFT headers it
needs, copied unchanged into `stretch/vendor/` with their license files. The C
wrapper (`stretch/src/wrapper.cpp`) is our own; it follows the approach of the
`signalsmith-stretch` crate by Colin Marc (MIT).

```
MIT License

Copyright (c) 2022 Geraint Luff / Signalsmith Audio Ltd.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Signalsmith Linear (`stretch/vendor/signalsmith-linear/`) is under the same MIT
license, Copyright (c) 2025 Signalsmith Audio.

## Ableton Link

Ableton Link (sharing tempo, phase and start/stop with other apps, `engine/src/link.rs`)
uses the Link SDK by Ableton AG, licensed under the GNU General Public License,
version 2 or (at your option) any later version (GPL-2.0-or-later). It is used
through the crate `rusty_link` (GPL-2.0-or-later), which builds the SDK and its
official C wrapper `abl_link` from source. Because the SDK allows any later version,
OhMyDAW uses it under GPL-3.0, and section 13 of GPL-3.0 and of AGPL-3.0 allows
combining GPL-3.0 and AGPL-3.0 code in one work: OhMyDAW as a whole stays
AGPL-3.0-or-later, the Link SDK keeps its own license. The SDK includes
asio-standalone (Boost Software License 1.0). Ableton Link is a trademark of
Ableton AG. See `docs/link.md`.

## whisper.cpp, whisper-rs and the Whisper model (speech to text)

Transcribe (`stt/`, `src-tauri/src/stt.rs`, `docs/stt.md`) runs whisper.cpp inside the app, through the Rust crate
`whisper-rs` (The Unlicense; it builds whisper.cpp from source). whisper.cpp and ggml: MIT License, Copyright (c)
2023-2024 The ggml authors. The speech model is OpenAI Whisper base (MIT License, Copyright (c) 2022 OpenAI) in the
ggml format of whisper.cpp; it is not part of the app or this repository: the app downloads `ggml-base.bin` from
huggingface.co/ggerganov/whisper.cpp on first use into its cache folder. Audio never leaves the computer. The model
download uses `ureq` (MIT OR Apache-2.0).

## Rust crates

The engine uses crates from crates.io under MIT, Apache-2.0 or similar
permissive licenses (for the effects: `realfft` and `rustfft`, MIT or
Apache-2.0; for hosting CLAP plugins: `clack-host`, `clack-extensions` and
`clap-sys`, MIT or Apache-2.0; for hosting VST3 plugins: `vst3` (bindings
generated from the VST 3 SDK headers, which Steinberg publishes under the MIT
license since SDK 3.8, Copyright (c) 2025, Steinberg Media Technologies GmbH),
MIT or Apache-2.0; `memmap2`, `winit` and `libloading`, MIT or Apache-2.0).
VST is a trademark of Steinberg Media Technologies GmbH. `cargo tree`
lists them all.

Plugins you load yourself are separate programs under their own licenses.

## ARA (Audio Random Access) API

ARA support (`plugins/src/ara/`, see `docs/ara.md`) uses the host side of the ARA 2 C API from the Celemony ARA SDK 2.3
(`ARA_API/ARAInterface.h` and `ARA_API/ARACLAP.h`), transcribed by hand into Rust structs and function tables. No SDK
source code is compiled into OhMyDAW. The SDK's test plug-in is only built for testing (`plugins/ci/ara-testplugin.sh`).

```
Copyright (c) 2012-2025, Celemony Software GmbH, All Rights Reserved.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
```

ARA is a trademark of Celemony Software GmbH.
