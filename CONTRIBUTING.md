# Contributing to OhMyDAW

Thanks for wanting to help. OhMyDAW is a complete DAW for Windows, Mac and
Linux: record, edit, mix and export. Bug fixes, features, sounds,
translations and docs are all welcome.

**Talk first for anything big.** Open an issue or ask in `💬｜general` on
[Discord](https://discord.gg/VF4EYPXdeQ) before you spend a weekend on it, so
we can agree on the approach. Small fixes can go straight to a pull request.
Issues labelled [`good first issue`](https://github.com/FROMJASP/ohmydaw/labels/good%20first%20issue)
are a good place to start.

## Run it locally

You need Node 22, [pnpm](https://pnpm.io) and PostgreSQL.

```bash
git clone https://github.com/FROMJASP/ohmydaw.git
cd ohmydaw
pnpm install
cp .env.example .env.local      # set DATABASE_URL to your own Postgres
pnpm db:push                    # create the tables
pnpm dev                        # http://localhost:4027
```

Open http://localhost:4027/studio: you can work without an account (projects
stay in your browser). To test accounts, create one at /login; the first
account on a fresh database gets the projects that have no owner.

Google and Discord sign-in are optional: the buttons only appear when
`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` or `DISCORD_CLIENT_ID`/
`DISCORD_CLIENT_SECRET` are set. To test the flow without them, set
`OAUTH_FAKE_URL` to a fake provider (see `src/lib/oauth.ts`).

The desktop app (Tauri) and the audio engine (Rust) need
[Rust](https://rustup.rs): `pnpm desktop` opens the app against your dev
server, `pnpm test:engine` runs the engine tests.

## Before you open a pull request

These run on every pull request and must pass:

```bash
pnpm exec tsc --noEmit -p .
pnpm lint
pnpm verify:theory
pnpm verify:native      # the native engine plays every sound the browser plays
pnpm verify:parity      # ...and sounds the same (needs `pnpm dev` running and Rust)
pnpm test:engine        # only if you touched engine/ or src-tauri/
```

Then:

1. Branch from `dev`, and open the pull request **into `dev`**. `main` is what
   runs on ohmydaw.com and only gets `dev` when a version is released.
2. Keep it to one thing. Two small pull requests are reviewed faster than one big one.
3. Describe what changed and how you tested it. A screenshot or a short
   recording for anything you can see.

The maintainer reviews every pull request. Expect questions, not silence; if a
week passes without an answer, ping on Discord.

## How the code works

| Where | What |
|---|---|
| `src/components/studio/` | The studio: Dashboard, Edit and Mix windows, drum editor, panels |
| `src/lib/theory.ts` and friends | Notes, keys, chords, analysis. Checked by `scripts/verify-theory.ts` |
| `src/lib/mixer.ts`, `effects.ts`, `comp.ts`, `regions.ts` | Playback, the mixer, effects, regions |
| `src/lib/bounce.ts` | Offline export, using the same code as playback |
| `src/lib/song.ts` | `SongData`: everything a project stores |
| `src/i18n/` | All text (English; the Dutch is kept but not shown) |
| `engine/` | The native audio engine (Rust, no Tauri) |
| `src-tauri/` | The desktop app shell |
| `drizzle/` | Database changes as SQL, safe to run twice |

This uses a recent Next.js with breaking changes from older versions; when in
doubt, read the guides in `node_modules/next/dist/docs/`.

## House rules

These keep OhMyDAW trustworthy and fast. Pull requests that break them get sent back.

- **Music theory is checked against a hand-written truth.** Changing notes,
  keys, chords, chord shapes or analysis? Add the expected values to
  `scripts/verify-theory.ts` by hand first, from a source you trust, and never
  by copying what the code prints. A wrong chord name or a transposition that
  lands on the wrong note is a bug, not a detail.
- **Everything you set in the studio is saved with the project** (`SongData`)
  and survives a reload. Test that with a reload.
- **Audio files the user brings in are copied into the project**, never only
  referenced, and a missing file can be found again.
- **Fast on every computer.** Heavy work (waveforms, analysis) goes in a
  Web Worker. Things that move every frame (playhead, meters, counters) update
  the DOM directly, not through React state.
- **Audio threads (Rust):** no locks, no allocation and no file access in audio
  callbacks. Only atomics and ring buffers.
- **No command on the main thread (Rust):** every `#[tauri::command]` is an
  `async fn` or `#[tauri::command(async)]`, so a device, lock or disk that hangs
  never freezes the whole app. `pnpm verify:native` checks it.
- **English only, for now.** New text goes into `src/i18n/` in English. The
  Dutch strings that are still there are not shown; you don't need to add them.
- **New sounds go into the native engine too.** Anything you can hear (a new
  track kind, instrument, effect) must play in the desktop engine and pass
  `verify:native` and `verify:parity`. The browser studio gets no new audio
  features of its own.
- **No em dashes**, in text or in code comments. Use a colon, a comma or a full stop.
- **No samples or impulse responses you don't own.** Drum sounds and reverbs
  are synthesized in code on purpose.
- **A database change** is a new numbered `.sql` file in `drizzle/` that is
  safe to run twice, plus the matching change in `src/db/schema.ts`.

## License

OhMyDAW is licensed under the [GNU AGPL v3.0 or later](LICENSE). By opening a
pull request you agree that your contribution is released under that license.
The app must keep showing a link to its source code.

## Conduct

Be kind. See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
