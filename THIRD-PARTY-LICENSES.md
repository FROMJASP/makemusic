# Third-party licenses

OhMyDAW is licensed under AGPL-3.0-or-later (see `LICENSE`). Some parts follow
or use code from others under these licenses.

## Own work, no third-party code

The loudness meter (`engine/src/loudness.rs`, `src/lib/loudness.ts`) and the voice
effects (de-esser, gate, noise reduction: `engine/src/fx/voice.rs`,
`src/lib/voiceFx.ts`) are written for OhMyDAW. The K-weighting filter of the
meter uses the published filter parameters of ITU-R BS.1770-4; the tests follow
the test signals described in EBU Tech 3341. No code from other projects.

## Chromium (Blink Web Audio)

The built-in effects in the audio engine (`engine/src/fx/`) follow the
algorithms of the Web Audio implementation in Chromium, so the app sounds the
same as the export: the biquad filter coefficients (`biquad.cc`), the dynamics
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
