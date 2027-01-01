# Architecture

The rule of the project: **every game rule lives in Blood.** JavaScript samples the keyboard and
gamepads, calls one Blood function per frame, and draws whatever state comes back. If the browser
adapter were deleted, the native binary and the tests would still play complete, identical
matches.

```mermaid
flowchart LR
  subgraph Browser["Windows browser (Chrome/Edge)"]
    KB[Keyboard / Gamepad API] --> IN[input.js<br/>keys to input bits]
    IN --> MAIN[main.js<br/>fixed 60 Hz loop,<br/>menus, character select]
    MAIN -->|bs_step state, in1, in2| WASM
    WASM -->|232-byte Game struct<br/>in linear memory| ENG[engine.js<br/>reads fields at<br/>layout.json offsets]
    ENG --> REN[render.js<br/>arena, fighters, HUD,<br/>sparks, shake]
    ENG --> AUD[audio.js<br/>samples or synth]
    REN --> CAN[(Canvas 384x224<br/>integer-scaled)]
  end
  subgraph Blood["Blood engine (game/*.blood)"]
    WASM[bloodsport.wasm<br/>bs_* exports]
    SIM[sim.blood<br/>step: states, physics,<br/>collision, damage, rounds]
    AI[ai.blood<br/>CPU opponent]
    MOV[moves.blood<br/>frame data]
    REP[replay.blood<br/>checksum, scripted replays]
    WASM --- SIM
    SIM --- AI
    SIM --- MOV
    SIM --- REP
  end
  subgraph Build["tools/build.sh (WSL)"]
    BC[blood build<br/>--target wasm32-unknown<br/>--emit cdylib] --> WASM
    BC --> H[bloodsport.h<br/>C header]
    H --> GL[gen_layout.py] --> LJ[layout.json<br/>offsets, constants,<br/>golden checksums]
    NAT[bloodsport-native<br/>golden replay] --> GL
  end
  LJ --> ENG
```

## The frame

```mermaid
sequenceDiagram
  participant RAF as requestAnimationFrame
  participant JS as main.js
  participant W as Blood (WASM)
  participant R as render.js
  RAF->>JS: timestamp
  loop while accumulator >= 16.67 ms (max 6 steps)
    JS->>JS: sample keyboard + gamepads to bits
    JS->>W: bs_step(state_ptr, p1_bits, p2_bits)
    W->>W: hit-stop? AI input, update both fighters, separate, hit tests (same snapshot), apply hits, advance phase
  end
  JS->>W: read state (DataView at layout.json offsets)
  JS->>R: draw(state)
```

* **Fixed 60 Hz simulation.** The display can run at any refresh rate; the accumulator steps the
  engine exactly once per 1/60 s and caps catch-up at 6 steps (so a backgrounded tab does not
  fast-forward the match when it returns).
* **No mutable globals.** Blood has no global mutable state across exported calls, which turned
  out to be a gift: the whole match is one flat `@repr(C) struct Game` (232 bytes), allocated once
  with `blood_alloc` and passed by pointer to every export. Replays, save states and rollback
  netcode all become "copy 232 bytes".
* **Determinism.** Integer fixed-point only (256 subunits per pixel), no floats, no clock, no
  host randomness. The CPU opponent uses an LCG seeded from the state. The same inputs give the
  same checksum natively and in WebAssembly; the page verifies this on load against the golden
  values `tools/build.sh` recorded from the native build.
* **Simultaneous hits** are resolved from one snapshot: both fighters' hit tests run before either
  hit is applied, so trades land on both sides.

## Engine model

| Piece | Details |
|---|---|
| Fighter states | IDLE, WALK, CROUCH, JUMP, ATTACK, BLOCK, HITSTUN, BLOCKSTUN, FALL, DOWN, KO, WIN |
| Match phases | INTRO (110 f), FIGHT, FINISH (120 f), ROUND_OVER (150 f), MATCH_OVER |
| Moves | Jab 4/3/9 (50), Kick 7/4/15 (80), Uppercut 6/4/24 (140, launch), Sweep 7/4/21 (70, low, knockdown), Air punch 3/7 (60), Air kick 4/9 (90). Format: startup/active/recovery frames (damage) |
| Boxes | Hurtbox per stance (standing 100 px, crouching 58, airborne 86, falling 16 to 56), one hitbox per move during active frames, pushbox half-width 15 px |
| Blocking | Standing block: high, mid, air. Crouching block: high, mid, low. Blockstun and pushback; a defender pinned at the wall transfers pushback to the attacker |
| Hit reactions | Hit-stop 8 frames (11 on knockdown, 5 on block), hitstun, knockback, launch, knockdown with invulnerable DOWN state |
| CPU | Plans (approach, retreat, block, low block, jab, kick, uppercut, sweep, jump-in) chosen by an in-engine seeded RNG; levels change block chance and reaction time |

## The JS/WASM boundary

`blood build --emit cdylib --emit-header build/bloodsport.h` produces both the module and a C header
describing every exported struct. `tools/gen_layout.py` parses the header (and cross-checks the
sizes against its `_Static_assert`s), copies every `pub const` from `game/*.blood`, and writes
`web/build/layout.json`. The JS never hard-codes an offset or a constant, so renaming or adding a
field in Blood cannot silently desynchronize the renderer.

Exports: `bs_state_size`, `bs_boxes_size`, `bs_init`, `bs_step`, `bs_set_options`, `bs_restart`,
`bs_boxes` (hitbox/hurtbox rectangles for the debug overlay), `bs_checksum`,
`bs_replay_checksum`, plus Blood's own `memory`, `blood_alloc`, `blood_free`.

## Rendering

Logical resolution 384x224, scaled by the largest whole number that fits the window, nearest
neighbour. The Foundry arena is pre-rendered once to an offscreen canvas, with animated layers
on top (furnace flicker light, embers, swinging chains). Fighters are drawn either from imported
sprite atlases (see [ASSETS.md](ASSETS.md)) or, until art exists for a pose, from a procedural
silhouette rig. Screen shake, sparks and blood particles are driven by event fields the engine
writes (`event`, `event_x`, `event_y`, `event_t`, `shake`), so effects line up with the frame a hit
really happened on.
