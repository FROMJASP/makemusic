<p align="center"><img src="brand/icon.svg" width="96" alt="OhMyDAW"></p>

# OhMyDAW

A free, open-source DAW in your browser and on your desktop. Write chords,
record yourself, program drums, mix and export, while the app explains the
music theory behind what you play.

**Try it:** [ohmydaw.com](https://ohmydaw.com) ·
**Talk:** [Discord](https://discord.gg/VF4EYPXdeQ) ·
**Help build it:** [CONTRIBUTING.md](CONTRIBUTING.md)

## What it does

- **Edit and Mix windows** in the style of Pro Tools: tracks, regions with
  fades and crossfades, takes and comping, a mixer with inserts (EQ,
  compressor, reverb, delay, limiter).
- **Recording** from any audio interface, with measured latency compensation
  and loop recording (one take per pass).
- **A drum sequencer** like FL Studio's channel rack, with synthesized sounds,
  swing, grooves and velocity.
- **Chords and theory**: type chords, see what they do in the key, get the
  diatonic chords of any key, transpose.
- **Export** to WAV (16 or 24 bit) or stems.
- **Your hotkeys**: sets per person, with templates from Pro Tools, Logic,
  Ableton, Cubase and REAPER.
- **English and Dutch.**

Recordings stay on your own computer; only the project data goes to the server.

## Run it yourself

```bash
pnpm install
cp .env.example .env.local      # DATABASE_URL to your own Postgres
pnpm db:push
pnpm dev                        # http://localhost:4027
```

More in [CONTRIBUTING.md](CONTRIBUTING.md), including the desktop app and the
Rust audio engine.

## License

[GNU AGPL v3.0 or later](LICENSE). If you run a changed version for other
people, you share your changes under the same license.
