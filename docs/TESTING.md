# Testing and verification

All tests are written in Blood with its built-in `test` blocks and run with `blood test` (25 tests,
about 11 s uncached on the development machine, under 1 s when Blood's verdict cache hits). They call the same
engine functions the WebAssembly build exports; nothing is mocked.

```bash
source env.sh
blood test                                   # everything
BLOOD_NO_VERDICT_CACHE=1 blood test          # force re-execution
blood test 'bloodsport.a move connects at most once'   # one test
```

## 1. Unit tests (`game/sim_tests.blood`)

Each starts from a hand-built position (`fight_at(x1, x2)`) and steps frame by frame.

| Area | Test |
|---|---|
| Frame data | every move's frame data adds up and its box faces forward |
| Attack timing | jab hitbox is live on exactly frames startup .. startup+active-1 |
| Damage | a jab connects on its first active frame and deals its listed damage |
| | a move connects at most once |
| Hurtboxes | a jab whiffs over a crouching opponent |
| Simultaneous hits | simultaneous jabs trade: both fighters take damage on the same frame |
| | a trade between a jab and a kick applies each move's own damage |
| Blocking | a standing block stops a jab: no damage, blockstun, pushback |
| | a sweep beats a standing block but not a crouching block |
| | can_block follows the height rules |
| Knockdown | an uppercut launches, the fighter lands and is invulnerable while down |
| Round logic | a KO ends the round, awards the win and resets positions and health |
| | best of three: two round wins take the match, START restarts it |
| | the round timer runs out to a draw when health is equal |
| | time out awards the round to the healthier fighter |
| Replays | replays are deterministic: same seed, same state, same checksum (2P and vs CPU) |

## 2. Seeded property tests (Blood `(seed: u64)` tests)

A test declared `test "name" (seed: u64)` runs once per seed (0 to 7 by default) and failures print a
replayable seed.

* **invariants hold on every frame of seeded random matches**: 8,000 frames of scripted random
  input per seed (rotating 2P, vs CPU and CPU vs CPU), checking health bounds, walls, ground, win counts,
  timer range, valid states and damage bookkeeping on every frame.
* **grounded fighters never overlap their pushboxes**: 4,000 frames per seed.
* **cpu vs cpu: both fighters act and every match reaches a result**: per seed, a hard-CPU mirror
  match with no human input must reach MATCH OVER with a valid winner inside 20,000 frames.
* **cpu vs cpu: both sides land hits**: per seed, each CPU lands at least one hit over a match.

CPU-vs-CPU unit tests: **replays are deterministic** (same seed, identical 232-byte state) and
**human inputs other than START are ignored** (mashing buttons during a CPU-vs-CPU match leaves the
state bit-for-bit identical to no input).

## 3. Property testing with `pkg/verify` (`game/verify_tests.blood`)

`blood pkg add verify --test` adds Blood's verification library as a test-only dependency.

* **random input tapes never break the per-frame combat rules**: `verify.property` draws a starting
  distance, a match length and every frame's input bits for both players from a `std.Tape` (150
  trials). After every frame it checks: health in range, no healing mid-round, no single frame
  removes more than the strongest move (140), a fighter in blockstun never loses health on that
  frame, pushboxes do not overlap, nobody is past a wall, and FINISH only follows a KO. On failure,
  `verify` shrinks the tape to a small counterexample and prints a `bt1_` replay token.

## 4. Exhaustive model check of a small combat world

`verify.spec(...).try_explore(...)` walks **every** reachable state of a model breadth-first and
checks the invariants on each one. The model is deliberately not a re-implementation: its
transition function **is the real engine `step`**. To make the world finite it narrows the
situation, never the rules:

* both fighters start 44 px apart in FIGHT, at 50 health (the first clean hit ends the exchange),
* each player picks one of five inputs every frame (neutral, standing block, crouching block, jab,
  sweep): 25 joint actions per state,
* fields that never feed back into the rules are cleared so equal situations merge. Each one was
  audited against where `sim.blood` reads it, and the reasoning is a comment above
  `canonical_fighter`: frame, events, shake, damage/hit counters; `phase_t` (only read outside
  FIGHT); `state_t` outside ATTACK and DOWN; `input` (overwritten before it is read); the bits of
  `prev_input` other than PUNCH, KICK and START. The round timer is frozen (time-outs have their
  own unit tests).

Result on the development machine: **Proved: 865,453 distinct states, 21,585,475 transitions, depth 263 frames**, in
about 11 s. Every one of those states satisfies all of the invariants listed in section 3.

What it took to get there (useful for the devlog):

| Attempt | Result |
|---|---|
| 150 health, no merging | Bounded: hit the 2,000,000-state cap (unbounded `state_t` counters make every idle frame a new state) |
| 50 health, no merging | Bounded at 2,000,000 |
| 150 health, audited merging | Bounded at 2,000,000, depth 123: positions x move timers x stun x health really is millions of states |
| **50 health, audited merging** | **Proved, 865,453 states** |

### Mutation gate

A proof is only worth something if the checker can fail. **the mutation gate: leaking chip damage
through a block is caught** runs the same exploration on a model with a planted bug (blocked hits
leak 5 health) and uses `verify.breaks(...).assert_caught()` to require a `Violated` verdict on the
`block` invariant. If someone weakened the invariant until it could not fire, this test would fail.

## 5. Browser checks

* On load, the page re-runs the golden replay (seed 42, 6,000 frames, both 2P and vs CPU) inside
  WebAssembly and compares the checksums with the ones the native build recorded in
  `layout.json`. The result shows on the title screen and in the F1 overlay.
* Verified in Chrome on Windows (2026-12-31) by injecting key events: title, 1P and 2P select,
  walking, crouching, jumping, block (0 damage), simultaneous jab trade (50 each), KO, round 2
  reset, best-of-three result, START restart, hitbox overlay, sprite atlas path.
