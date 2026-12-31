# Assets: sprites, art brief, audio

## Sprite import pipeline

Artwork is made elsewhere (on a separate art machine, any renderer, or photographed actors on a green
screen) and arrives as plain PNG frames. The pipeline is a single script that runs in a project
virtualenv (Pillow 11.3.0, no GPU, no CUDA):

```bash
cd ~/projects/bloodsport
python3 -m venv .venv && .venv/bin/pip install pillow==11.3.0     # once
.venv/bin/python tools/import_sprites.py                          # all characters under art/
.venv/bin/python tools/import_sprites.py rivet                    # just one
```

Input:

```
art/<character>/<anim>_<nn>.png    e.g. art/rivet/idle_00.png ... idle_05.png, art/rivet/jab_00.png
art/<character>/import.json        optional settings
```

`import.json` (all optional):

```json
{ "key": "#00ff00", "tolerance": 90, "height": 104, "colors": 48,
  "reference": "idle_00", "slot": 0, "anchors": { "jump_02": [512, 880] }, "fps": { "idle": 6 } }
```

What it does, per character:

1. **Keys out the backdrop**: a chroma colour (with green despill) or the PNG's own alpha.
2. **One scale for every frame**, chosen so the reference frame stands `height` game pixels tall
   (104 matches the engine's 100 px standing hurtbox). One factor for all frames keeps the
   character's size constant between poses, as a locked-off camera would.
3. **One shared palette** of `colors` entries (median cut) for all frames of a character, no
   dithering: the period "digitized" look, and no palette shimmer between frames.
4. **Hard 1-bit alpha**, like the hardware of the era.
5. **Foot anchors**: the floor line is taken from the reference frame, so feet stay planted as
   poses change. Jump and air frames anchor at their own lowest pixel; any frame can be overridden
   in `anchors` (source-pixel coordinates).
6. **Packs an atlas**: `web/assets/sprites/<character>.png` plus `<character>.json` (rectangles,
   anchors, animation lists), and registers the character in `web/assets/sprites/index.json`.

The renderer uses an imported animation whenever it exists and falls back to the procedural
silhouette rig for anything missing, so art can be delivered one move at a time. `?sprites=off`
forces silhouettes; `?sprites=test` loads the pipeline test set.

Pipeline self-test (crude, deliberately labelled TEST frames):

```bash
.venv/bin/python tools/make_test_art.py
.venv/bin/python tools/import_sprites.py --art art-test --out web/assets/sprites-test
# open http://localhost:8137/?sprites=test
```

Measured on the development machine: 13 frames keyed, scaled, palettized and packed in 0.76 s.

### Animation names the renderer maps to engine states

| Animation | Engine state | Frames (suggested) | Notes |
|---|---|---|---|
| `idle` | IDLE | 4 to 6 | loops |
| `walk` | WALK | 6 to 8 | loops; one cycle, facing right |
| `crouch` | CROUCH | 1 to 2 | |
| `jump` | JUMP | 3 to 4 | plays once over the jump |
| `block`, `crouch_block` | BLOCK, BLOCKSTUN | 1 to 2 each | |
| `jab`, `kick`, `uppercut`, `sweep` | ATTACK | 3 each | frame 0 = startup, middle = active (the hit), last = recovery |
| `air_punch`, `air_kick` | ATTACK (airborne) | 2 to 3 | |
| `hitstun` | HITSTUN | 1 to 2 | |
| `fall`, `down` | FALL, DOWN | 2, 1 | `down` lying flat |
| `ko`, `win` | KO (time-out loss), WIN | 1 to 2 each | |

All frames face **right**; the game mirrors them.

## Art brief

Two original fighters, one original arena. Aim for the look of early-1990s digitized arcade
fighters (real-looking people captured on video, hard rim light, high contrast, limited palette)
without imitating any specific game's characters, costumes or logos.

* **RIVET** (P1 default): foundry brawler. Broad, heavy build. Rust-orange and soot palette:
  leather work apron cut into a fighting vest, riveted leather bracers, a burnt-orange headband,
  heavy boots, hand wraps. Moves like a drop hammer: wide stance, short powerful strikes.
* **VESPER** (P2 default): night-shift welder. Lean, quick. Dark teal and black: fitted
  heat-resistant suit, a welder's half-mask with a teal visor slit, gloves, a violet accent. Light
  on the feet, long reach.
* **The Foundry** (arena): riveted steel wall plates, a furnace mouth behind a grate as the key
  light, catwalks, pipes, hazard-striped floor edges, hanging chains, embers.

Capture spec that suits the importer:

* full body in frame with margin, camera locked off, orthographic or long lens, side view facing
  right, same distance for every pose;
* flat chroma green (#00ff00) or transparent background;
* strong warm key light from the furnace side plus a cool rim light; avoid soft shadows on the
  backdrop;
* about 800 to 1200 px tall source frames (the importer scales down to about 104 px);
* consistent costume, colours and proportions across every pose (generate from one reference
  sheet, or render one rigged 3D model, rather than prompting each frame independently);
* name frames by animation, as in the table above.

No CUDA is needed in the game: the importer and the browser use only the CPU and Canvas 2D. GPU
work belongs on the art machines.

## Audio

`web/assets/audio.json` maps game cues (`hit_light`, `hit_heavy`, `block`, `whoosh`, `fall`, `ko`,
`fight_call`, `menu`) and music (`menu`, `fight`) to files under `web/assets/`. Any file that is
missing falls back to a synthesized WebAudio sound, so the game is never silent and never broken by
an absent file. Several files per cue are picked at random with slight pitch variation.

**Licensed media goes in `web/assets/licensed/`, which is git-ignored** (as is `*.wav`). Third-party
audio (for example Envato Elements items) is licensed to the account that downloaded it and must not
be committed or redistributed with the source. Record each licensed item in the table below.

Prepare (trim, fade, peak-normalize to -1 dBFS, mono 44.1 kHz) with
`tools/prepare_licensed_audio.sh` after extracting the downloads to `~/bloodsport-envato-dl/x/<cue>/`.

| Cue file(s) | Envato Elements item | Author | Licence |
|---|---|---|---|
| `hit_light.wav` | Combat Game Punch 1 | FxProSound | Project licence "Bloodsport", 2026-12-31 |
| `hit_heavy.wav` | Fighting Game Designed Combat Hits Punch Bone Break Impact 13 (file inside: Impact_02) | Ghetty | Project licence "Bloodsport", 2026-12-31 |
| `block.wav`, `hit_heavy2.wav` | Martial Arts Fight Block and Body Kick Impact (split into the block and the kick impact) | sounddogs | Project licence "Bloodsport", 2026-12-31 |
| `whoosh1-4.wav` | Martial Arts Whooshes | applehillstudios | Project licence "Bloodsport", 2026-12-31 |
| `fall.wav` | Body Fall Thud | prosoundfx | Project licence "Bloodsport", 2026-12-31 |
| `fight_call.wav` | Fight Announcer Let The Fight Begin | applehillstudios | Project licence "Bloodsport", 2026-12-31 |
| `music_fight.mp3` | Aggressive Industrial Rock | FreshmanSound | Project licence "Bloodsport", 2026-12-31 |
| `music_menu.wav` | Dark Game Menu Loop | ArtIss | Project licence "Bloodsport", 2026-12-31 |

`ko` and `menu` cues still use the synthesized fallback. Licence certificates are available in the
Envato account's downloads.
