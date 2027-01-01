# BLOODSPORT development log

*Learning Blood by building an arcade fighter. Written as a running log, one entry per session, so
each entry can become an episode or segment of a Frank's World series. Times are wall-clock on the
development machine (Windows 11, WSL2 Ubuntu 24.04, 16 vCPU, 128 GB RAM, RX 6700 XT).*

---

## Episode 1: "A language from last Tuesday" (2026-12-31)

### What Blood is, as of v0.0.28

Blood is a new systems language from the OpenCode team (`anomalyco/blood`, MIT licence). It is
pre-alpha: v0.0.28 was tagged on 2026-12-30, the day before this project started. It compiles
through a C backend (it needs clang 16 or newer) and can target WebAssembly (it needs `wasm-ld`). The
repository ships a coding-agent skill (`skills/blood/SKILL.md`) and the release bundles a guide,
which is a strong hint about who the authors expect to be writing a lot of Blood.

Things that stood out on day one:

* `let` bindings are mutable; mutation and moves are marked **at the call site** (`step(mut g, ...)`),
  so reading a call tells you what it can change.
* Effects are part of a function's signature: `fn main() -> u8 needs { std.sys.Stdio, std.sys.Env }
  fails { std.sys.IoError }`. Pure code is the default and the compiler knows it.
* Tests are a language feature: `test "name" { assert ... }`, and `test "name" (seed: u64)` runs the
  body once per seed and prints a replayable seed on failure.
* There is no `as` cast; numeric conversions are explicit methods (`x.to_i32()`), and overflow
  traps unless you opt in with `@overflow(wrap)`.
* Passing test verdicts are cached by a digest of the code they depend on. Re-running an unchanged
  suite is nearly instant, which is lovely until you want to time it
  (`BLOOD_NO_VERDICT_CACHE=1`).

### Installing it without touching the system

Rules for this project: no driver changes, no reboots, no new WSL distributions, nothing
system-wide. `sudo` in this WSL needs a password anyway, so the toolchain is entirely user-local:

* Blood 0.0.28 release tarball, SHA-256 checked against the published `SHA256SUMS.txt`, unpacked to
  `~/.blood/0.0.28/`.
* Ubuntu's own `clang-18` and `lld-18` packages fetched with `apt-get download` and unpacked with
  `dpkg -x` into `~/.local/llvm-18`, plus three tiny wrapper scripts that set `LD_LIBRARY_PATH`. No
  package database changes; deleting the folder uninstalls it.
* `env.sh` points Blood at them with `BLOOD_CC` and `BLOOD_WASM_LD`.

`tools/setup_toolchain.sh` now does all of this in one step, for Linux x86_64 and arm64 (Blood
publishes both) and macOS arm64.

### Proving the WebAssembly path first

Before writing any game, a 30-line probe answered the question that could sink the plan: can
JavaScript drive a Blood WebAssembly module that owns nested structs? Yes:

* `blood build --target wasm32-unknown --emit cdylib` produces a module with **no imports**. It
  exports `memory`, `blood_alloc`, `blood_free` and any function marked `@export("name")` (they must
  also match the `Ffi { symbols: [...] }` list in `package.blood`).
* **Blood has no mutable globals that survive between exported calls.** So the game state cannot
  live "inside" the module. The workaround became the design: the whole match is one flat
  `@repr(C) struct Game`, JavaScript allocates it with `blood_alloc`, and every export takes a
  pointer to it. The probe moved a fighter from x=100 to x=115 and JS read 115 back.
* `--emit-header` writes a C header for the exported structs. A small Python script turns it into
  `layout.json` (field offsets plus every `pub const`), so the JS never hard-codes an offset.

### The engine

About 930 lines of Blood: fixed-point physics (256 subunits per pixel), twelve fighter states,
frame data for six moves, hurtboxes per stance, hitboxes per active frame, blocking by height,
hit-stop, pushback (transferred to the attacker when the defender is pinned at a wall), knockdowns,
round timer, KO, best of three, and a CPU opponent that plans with a seeded LCG. It is one pure
function: `step(mut g: Game, in1: u32, in2: u32)`. The whole match state is 224 bytes.

Simultaneous hits were designed in from the start: both hit tests read the same snapshot before
either hit is applied, so two jabs on the same frame trade.

### Tests found a real bug on the first run

First `blood test`: 14 passed, 2 failed, 2 refused to compile.

* **Real bug:** pressing START after a match ended did nothing. The engine copied this frame's
  input into `prev_input` before the phase logic looked for a fresh START press, so the press was
  never "fresh". Fixed by reading the START edge at the top of `step`.
* A test bug: the blocking test checked pushback while the game was still frozen in hit-stop.
* The two refusals were type errors: `for i in 0..8000` makes `i` a `u64`, so it needs `.to_i32()`.

After that: 18 of 18 passing.

### Into the browser

The adapter is plain ES modules: no framework, no bundler, no build step. A fixed 60 Hz
accumulator calls `bs_step` once per 1/60 s regardless of the monitor's refresh rate. The renderer
draws a 384x224 canvas (arcade-like proportions), integer-scaled with nearest-neighbour filtering,
and an industrial arena (the Foundry) with furnace light, embers and chains. Until real art exists,
the fighters are procedural silhouettes with a rim light.

On load the page re-runs the native build's golden replay inside WebAssembly (12,000 frames,
both modes) and compares checksums: they match, in about 3 ms.

Verified in Chrome on Windows by injecting key events: menus, character select, walking, crouching,
jumping, a standing block taking 0 damage, two simultaneous jabs both landing for 50, KO, round 2
reset, best-of-three result, and START restart.

### Verification: from tests to a proof

Blood ships a verification library, `pkg/verify` (`blood pkg add verify --test`). Three things
from it went in:

1. **Property testing** over a `std.Tape`: random starting distances, match lengths and per-frame
   inputs, checking the combat rules after every frame. On failure it shrinks to a small
   counterexample and prints a replay token.
2. **Exhaustive exploration**: `verify.spec(model).try_explore(...)` walks every reachable state.
   The model's transition function is the real engine `step`, not a copy of the rules.
3. **A mutation gate**: the same exploration with a planted bug (blocked hits leak 5 health) must
   come back `Violated`, which proves the checker can actually catch that class of bug.

The interesting part was making the world finite. The first attempts hit the 2,000,000-state cap:
the `state_t` frame counter keeps growing while a fighter stands still, so every idle frame was a
"new" state. The fix had to be sound, not just convenient, so each field that could be merged was
checked against every place `sim.blood` reads it before being cleared. Even then, full health
produced millions of genuinely different states (positions x move timers x stun x health). With 50
health (the first clean hit ends the exchange) the walk completes:

> **Proved: 865,453 states, 21,585,475 transitions, depth 263 frames, about 11 seconds.**

Every state satisfies: health in range, no healing, no frame removing more than the strongest
move, no damage through a block, no pushbox overlap, nobody through a wall, and no round finish
without a KO.

### Art and sound plumbing

* `tools/import_sprites.py` turns green-screen or alpha PNG frames from any art machine into game
  atlases: chroma key with despill, one scale per character, one shared reduced palette (the
  digitized look), hard 1-bit alpha, foot anchors, packed atlas plus JSON. It runs on the CPU with
  Pillow in a project virtualenv. A test set proves it end to end (13 frames in 0.76 s).
* Audio cues and music come from a manifest; licensed files live in a git-ignored folder and
  every missing file falls back to a synthesized sound.

### Numbers (development machine)

| | |
|---|---|
| WASM build | 0.48 to 0.63 s warm, 5.8 s cold |
| Native build | 0.96 s warm, 6.2 s cold |
| Tests | 21 tests (25 after Episode 2), 10.9 s uncached (the exhaustive walk), under 1 s cached |
| Native step | 36 to 50 ns per frame |
| WASM step in Chrome | about 0.25 µs per frame |
| Module size | 16,622 bytes, zero imports |

### Compiler limitations and rough edges actually met

| Issue | Workaround |
|---|---|
| No mutable globals across exported WASM calls | State struct allocated by JS with `blood_alloc`, passed by pointer to every export (turned out to be the better design) |
| Putting `--export-memory` in `ld_flags` under `common` also applied it to native test links, which failed with "unknown argument" | Remove it: `--emit cdylib` adds `--export-memory` by itself |
| Needs clang 16+ and wasm-ld; system install needs sudo | User-local extraction of Ubuntu's clang-18/lld-18 debs plus wrapper scripts |
| `blood new` puts `main.blood` at the package root, not `src/` | Follow the generated layout; subfolders such as `game/` are picked up automatically |
| Range loop counters are `u64`; no implicit widening or narrowing, no `as` | Explicit `.to_i32()` and friends everywhere |
| Exploring a model needs `Hash` on the state | `@derive(Copy, Eq, Hash)` on the `@repr(C)` structs; no layout or checksum change |
| Verdict cache makes repeated timings meaningless | `BLOOD_NO_VERDICT_CACHE=1` when measuring |
| Pre-alpha churn: each release has an `api-diff.txt` | Pin 0.0.28 and read the diff before upgrading |

Environment gotchas (not Blood's fault, but they cost time):

* WSL's `/tmp` is wiped when the distro idles and shuts down: keep work in the project.
* Git Bash rewrites `/mnt/c/...` arguments passed to `wsl.exe` unless `MSYS_NO_PATHCONV=1` is set.
* Python's `http.server` speaks HTTP/1.0, one TCP connection per file. Through the WSL2 localhost
  relay, a burst of small requests occasionally stalled one connection until it timed out, and the
  game hung waiting for an optional file. Fixes: HTTP/1.1 keep-alive in `tools/devserver.py`,
  `no-store` caching (stale modules were also being served after edits), and timeouts on every
  optional fetch.

### Next

* Real digitized art for RIVET and VESPER through the importer.
* Licensed sound effects and music (Envato), kept out of git.
* Special moves, and a throw to beat blocking.
* Rollback-ready netplay is now plausible: the entire match is a 224-byte struct and `step` is
  pure.

## Episode 2: "Insert coin" (2027-01-01)

Two requests: let two AIs fight each other, and add the attract-mode demo that old arcade cabinets
played while nobody was at the controls.

**In Blood.** The AI was written for player 2 only: it read `g.p2` as "me" and kept one plan and
countdown in `g.ai_plan` / `g.ai_t`. Generalizing it took one new function, `ai_input_for(g, side)`,
that picks "me" and "foe" by side and keeps player 1's plan in two new `Game` fields
(`ai1_plan`, `ai1_t`). Mode 2 in `step` drives both sides from it and lets only a human START through,
so a finished CPU match can still be restarted. The old `ai_input(g)` is now a one-line wrapper.

The check that mattered: **the golden replay checksums did not change** (2P 381288018, vs CPU
2203172226), so the refactor is behavior-preserving for every existing mode. The state grew from
224 to 232 bytes; `layout.json` is regenerated by the build, so the browser adapter needed no offset
edits.

Blood caught one thing: `let hits1 = 0` compared against `0` has no type to infer from (both sides
are untyped literals), and `blood test` refused it with `untyped_literal` instead of guessing. The fix
is `let hits1: i32 = 0`.

Four new tests (25 total): every seeded CPU-vs-CPU match reaches a result, both sides land hits,
CPU-vs-CPU replays are deterministic, and button-mashing during a CPU match changes nothing.

**In the browser.** A CPU VS CPU menu item, and the attract loop: 12 idle seconds on the title
start a hard-CPU mirror match with random sides, "DEMO PLAY / PRESS ANY KEY" blinking at the bottom.
Any key returns to the title without also selecting a menu item; after the match the demo cycles
back to the title on its own. Verified in Chrome: demo start, interrupt, a full CPU match to a
result (about 6,000 to 8,000 frames), START restart, and the demo-to-title cycle.

| | |
|---|---|
| WASM size | 16,622 -> 16,850 bytes |
| Native replay | 37 to 42 ns per frame (unchanged) |

