# BLOODSPORT

An original 2D arcade fighting game in the spirit of early-1990s digitized arcade fighters. The
whole game engine (fighter states, physics, collision, attack frames, damage, rounds, CPU opponent)
is written in **[Blood](https://blood-lang.org/)**, compiled to WebAssembly, and driven by a thin
HTML Canvas/JavaScript adapter that only reads input and draws.

All characters (RIVET, VESPER), the arena (the Foundry), moves, artwork and code are original. No
assets from any existing game are used.

| | |
|---|---|
| Language | [Blood](https://github.com/anomalyco/blood) 0.0.28 (pre-alpha, pinned: `#de7e0ab5`, tag `v0.0.28`) |
| Engine | 928 lines of Blood + 476 lines of Blood tests |
| WebAssembly module | 16,622 bytes, no imports |
| Adapter | ~920 lines of plain JS (ES modules, no framework, no build step) |
| Status | First playable build: two fighters, one arena, 2P and vs-CPU, placeholder silhouettes |

## Quick start

The compiled engine (`web/build/bloodsport.wasm`) is committed, so you don't need the Blood
toolchain just to play. Any machine with Python 3 and a modern browser works:

```bash
git clone https://github.com/FrankLaVigne/BloodSport.git
cd BloodSport
python3 tools/devserver.py        # serves web/ on http://localhost:8137/
```

Open **http://localhost:8137/**, press Enter, and fight. Stop the server with Ctrl+C. On the
title screen the green line confirms that the browser's WebAssembly build re-ran the golden
replay and produced the same checksum as the native build.

Sound effects and music licensed for the original project are **not** in this repository
(`web/assets/licensed/` is git-ignored). Without them the game falls back to built-in synthesized
sounds; see [docs/ASSETS.md](docs/ASSETS.md) to drop in your own.

### Running in WSL on Windows

```powershell
wsl -d Ubuntu -- bash -lc "cd ~/projects/bloodsport && tools/serve.sh"
```

WSL2 forwards localhost, so http://localhost:8137/ works in a Windows browser. The server binds to
127.0.0.1 only by default.

### Playing from other machines on your LAN

1. Start the server listening on WSL's network address: `tools/serve.sh 8137 lan`
2. In an **elevated** PowerShell on the Windows host, run
   `powershell -ExecutionPolicy Bypass -File tools\lan_forward.ps1`. It forwards port 8137 on each
   LAN address to WSL and adds one firewall rule limited to the local subnet, then prints the URLs
   to open (for example `http://192.168.1.100:8137/`).
3. WSL's internal address can change after a reboot or `wsl --shutdown`; rerun the script to
   refresh. `lan_forward.ps1 -Remove` undoes the forward and the firewall rule.

On a Mac or Linux box, `python3 tools/devserver.py 8137 0.0.0.0` is enough.

### Controls

| | Player 1 | Player 2 |
|---|---|---|
| Move / crouch | A D / S | ← → / ↓ |
| Jump | W | ↑ |
| Punch | F | `,` or Numpad 1 or K |
| Kick | G | `.` or Numpad 2 or L |
| Block | H | `/` or Numpad 3 or ; |

| Combination | Move |
|---|---|
| Punch | Jab (fast, high) |
| Kick | Kick (mid) |
| Down + Punch | Uppercut (launches, knockdown) |
| Down + Kick | Sweep (low, knockdown) |
| Punch / Kick in the air | Air punch / air kick |
| Block (standing) | Stops high, mid and air attacks |
| Down + Block | Stops high, mid and low attacks |

Enter = start/confirm, Esc = menu, P = pause, R = restart the match, F1 (or `) = hitbox and
performance overlay. Standard gamepads work (pad 1 = P1, pad 2 = P2): d-pad/left stick to move,
A/X punch, B/Y kick, bumpers/triggers block, Start = start.

Rules: best of three rounds, 99-second rounds, 1000 health. Time-out goes to the healthier fighter
(equal health gives both a round). START restarts a finished match.

### Modes

| Menu item | What happens |
|---|---|
| 1 PLAYER VS CPU | You against the CPU at the chosen level |
| 2 PLAYERS | Local head-to-head on one keyboard (or two gamepads) |
| CPU VS CPU | Sit back and watch two CPU fighters go at it; START replays, Esc returns to the menu |
| Attract demo | Leave the title screen alone for 12 seconds and a CPU-vs-CPU demo plays, like an arcade cabinet waiting for a coin. Any key or button returns to the title; after the match it cycles back by itself |

Both CPU fighters run the same deterministic AI in Blood, each with its own plan and both drawing
from the match's single seeded generator, so a CPU-vs-CPU match replays exactly too.

## Build and test

```bash
tools/setup_toolchain.sh   # once per machine: Blood 0.0.28 + user-local clang/wasm-ld (no sudo)
source env.sh
tools/build.sh             # tests, native binary, WASM, layout.json; prints timings
tools/build.sh --quick     # same without tests
```

| Command | What it does |
|---|---|
| `blood test` | All 25 tests (unit, seeded property, exhaustive model check, mutation gate) |
| `blood test 'bloodsport.simultaneous jabs trade'` | One test by name |
| `BLOOD_NO_VERDICT_CACHE=1 blood test` | Force re-execution (Blood caches passing verdicts by code digest) |
| `build/bloodsport-native 36000 7` | Native headless replay: frames, seed; prints checksums and ns/frame |
| `blood check` | Type-check without building |

See [docs/TESTING.md](docs/TESTING.md) for what each test proves.

## Measured on the development machine (WSL2 Ubuntu 24.04, 16 vCPU, RX 6700 XT unused by the engine)

| | Time |
|---|---|
| WebAssembly build | 0.48 to 0.63 s (5.8 s on the very first build, cold store) |
| Native build | 0.96 s warm (6.2 s cold) |
| Full test suite, uncached | 10.9 s (dominated by the exhaustive model check) |
| Full test suite, cached | under 1 s |
| Native simulation | 36 to 50 ns per frame (about 330,000x faster than real time) |
| WASM in Chrome | 12,000-frame replay check in about 3 ms (about 0.25 µs/frame) |
| State size | 232 bytes (the entire match) |

## Portability

`web/` is a static site, so any static file server works. Nothing depends on CUDA or a specific
GPU; drawing is plain Canvas 2D (developed on an AMD Radeon RX 6700 XT).

To rebuild on another machine, `tools/setup_toolchain.sh` handles Linux x86_64 and arm64
(Blood publishes both) and macOS arm64 (Blood release + Homebrew LLVM for wasm-ld).

## Layout

```
game/            the engine, in Blood (namespace bloodsport)
  types.blood      constants, Fighter, Game (flat @repr(C) structs shared with JS)
  moves.blood      frame data table
  sim.blood        the 60 Hz step: input, states, physics, collision, damage, rounds
  ai.blood         deterministic CPU opponent (seeded LCG, three levels)
  replay.blood     scripted inputs, FNV-1a checksum, headless replays
  wasm.blood       @export("bs_*") functions for the browser
  cli.blood        native replay/benchmark entry point
  *_tests.blood    tests (see docs/TESTING.md)
web/             browser adapter: index.html, js/{main,engine,input,render,audio}.js
  build/           generated: bloodsport.wasm, layout.json (struct offsets + constants)
  assets/          audio.json manifest, sprites/ (imported art), licensed/ (git-ignored)
tools/           build.sh, serve.sh, devserver.py, lan_forward.ps1, gen_layout.py, setup_toolchain.sh,
                 import_sprites.py (art pipeline), make_test_art.py
docs/            ARCHITECTURE.md, TESTING.md, ASSETS.md, DEVLOG.md
```

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the pieces fit, with diagrams
- [docs/TESTING.md](docs/TESTING.md): tests, property testing and the exhaustive combat model
- [docs/ASSETS.md](docs/ASSETS.md): sprite import pipeline, art brief, audio and licensing
- [docs/DEVLOG.md](docs/DEVLOG.md): development log, written for a Frank's World series on
  learning Blood by building Bloodsport, including the compiler limitations met along the way

## License

Code and original artwork: [MIT](LICENSE). Third-party audio used locally is licensed separately and
is not distributed here.
