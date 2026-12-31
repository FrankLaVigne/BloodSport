#!/usr/bin/env python3
"""Bloodsport sprite importer: turns rendered or photographed frames into game-ready atlases.

Artwork is produced elsewhere (on any machine, with any tool you like) and dropped in as plain PNGs:

    art/<character>/<anim>_<nn>.png      e.g. art/rivet/idle_00.png, art/rivet/jab_02.png
    art/<character>/import.json          optional settings (see DEFAULTS below)

For each character this script
  1. keys out the backdrop (a chroma colour such as #00ff00, or the PNG's own alpha),
  2. scales every frame by ONE factor so the reference frame (idle_00) stands `height` px tall,
  3. reduces all frames to one shared palette of `colors` entries (the digitized arcade look),
  4. hardens alpha to 1 bit (no soft edges, as on period hardware),
  5. packs the frames into web/assets/sprites/<character>.png with a JSON map of rectangles and
     foot anchors, and registers the character in web/assets/sprites/index.json.

Animation names the renderer understands (anything else is kept but unused):
  idle walk crouch jump block crouch_block hitstun fall down ko win jab kick uppercut sweep
  air_punch air_kick
Missing animations fall back to the built-in silhouette rig, so art can arrive a piece at a time.

Usage:  .venv/bin/python tools/import_sprites.py [--art art] [--out web/assets/sprites] [names...]
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

from PIL import Image

DEFAULTS = {
    "key": "alpha",          # "alpha" or a hex colour like "#00ff00"
    "tolerance": 90,         # colour distance for chroma keying (0-441)
    "height": 104,           # standing height in game pixels (engine hurtbox is 100 px)
    "colors": 48,            # shared palette size
    "reference": "idle_00",  # frame that defines the scale and the default anchor
    "slot": None,            # engine character index (0 = RIVET, 1 = VESPER); default by name
    "anchors": {},           # per-frame overrides: {"jump_01": [x, y]} in source pixels
    "fps": {},               # per-animation playback rate override (frames per second)
}
FRAME_RE = re.compile(r"^(?P<anim>[a-z_]+?)_(?P<n>\d+)$")
SLOTS = {"rivet": 0, "vesper": 1}


def parse_hex(c: str) -> tuple[int, int, int]:
    c = c.lstrip("#")
    return int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)


def key_out(img: Image.Image, key: str, tol: int) -> Image.Image:
    img = img.convert("RGBA")
    if key == "alpha":
        return img
    kr, kg, kb = parse_hex(key)
    px = img.load()
    w, h = img.size
    tol2 = tol * tol
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            d = (r - kr) ** 2 + (g - kg) ** 2 + (b - kb) ** 2
            if d <= tol2:
                px[x, y] = (0, 0, 0, 0)
            elif kg > kr and kg > kb and g > max(r, b):
                # despill: pull green fringe toward the neighbouring channels
                px[x, y] = (r, max(r, b), b, a)
    return img


def opaque_bbox(img: Image.Image) -> tuple[int, int, int, int] | None:
    return img.getchannel("A").point(lambda v: 255 if v >= 128 else 0).getbbox()


def shelf_pack(sizes: list[tuple[str, int, int]], max_w: int = 1024, pad: int = 1):
    """Simple shelf packer: tallest first. Returns ({name: (x, y)}, atlas_w, atlas_h)."""
    order = sorted(sizes, key=lambda s: -s[2])
    x = y = shelf_h = 0
    pos = {}
    width = 0
    for name, w, h in order:
        if x + w + pad > max_w:
            y += shelf_h + pad
            x = shelf_h = 0
        pos[name] = (x, y)
        x += w + pad
        shelf_h = max(shelf_h, h)
        width = max(width, x)
    return pos, max(1, width), max(1, y + shelf_h)


def import_character(src: Path, out: Path) -> dict:
    name = src.name.lower()
    cfg = dict(DEFAULTS)
    if (src / "import.json").exists():
        cfg.update(json.loads((src / "import.json").read_text()))
    frames: dict[str, Image.Image] = {}
    for p in sorted(src.glob("*.png")):
        if FRAME_RE.match(p.stem):
            frames[p.stem] = key_out(Image.open(p), cfg["key"], int(cfg["tolerance"]))
    if not frames:
        raise SystemExit(f"{src}: no frames named <anim>_<nn>.png")
    ref_name = cfg["reference"] if cfg["reference"] in frames else sorted(frames)[0]
    ref_box = opaque_bbox(frames[ref_name])
    if not ref_box:
        raise SystemExit(f"{src}/{ref_name}.png is fully transparent after keying")
    scale = cfg["height"] / (ref_box[3] - ref_box[1])

    # Trim, scale with one factor, remember the anchor (bottom centre of the reference footprint).
    trimmed: dict[str, tuple[Image.Image, int, int]] = {}
    ref_cx = (ref_box[0] + ref_box[2]) / 2
    for fname, img in frames.items():
        box = opaque_bbox(img)
        if not box:
            continue
        crop = img.crop(box)
        ax_src, ay_src = cfg["anchors"].get(fname, (ref_cx, box[3] if fname.startswith(("jump", "air_")) else ref_box[3]))
        w = max(1, round(crop.width * scale))
        h = max(1, round(crop.height * scale))
        small = crop.resize((w, h), Image.LANCZOS)
        trimmed[fname] = (small, round((ax_src - box[0]) * scale), round((ay_src - box[1]) * scale))

    # One shared palette across the character, then hard 1-bit alpha.
    strip_w = sum(t[0].width for t in trimmed.values())
    strip_h = max(t[0].height for t in trimmed.values())
    strip = Image.new("RGB", (strip_w, strip_h), (0, 0, 0))
    x = 0
    for small, _, _ in trimmed.values():
        strip.paste(small.convert("RGB"), (x, 0), small.getchannel("A").point(lambda v: 255 if v >= 128 else 0))
        x += small.width
    palette_img = strip.quantize(colors=int(cfg["colors"]), method=Image.Quantize.MEDIANCUT)
    finished: dict[str, tuple[Image.Image, int, int]] = {}
    for fname, (small, ax, ay) in trimmed.items():
        rgb = small.convert("RGB").quantize(palette=palette_img, dither=Image.Dither.NONE).convert("RGB")
        alpha = small.getchannel("A").point(lambda v: 255 if v >= 128 else 0)
        rgba = rgb.convert("RGBA")
        rgba.putalpha(alpha)
        finished[fname] = (rgba, ax, ay)

    pos, aw, ah = shelf_pack([(n, f[0].width, f[0].height) for n, f in finished.items()])
    atlas = Image.new("RGBA", (aw, ah), (0, 0, 0, 0))
    meta_frames = {}
    anims: dict[str, list[str]] = {}
    for fname, (img, ax, ay) in sorted(finished.items()):
        x, y = pos[fname]
        atlas.paste(img, (x, y))
        meta_frames[fname] = {"x": x, "y": y, "w": img.width, "h": img.height, "ax": ax, "ay": ay}
        anims.setdefault(FRAME_RE.match(fname)["anim"], []).append(fname)
    out.mkdir(parents=True, exist_ok=True)
    atlas.save(out / f"{name}.png", optimize=True)
    slot = cfg["slot"] if cfg["slot"] is not None else SLOTS.get(name)
    meta = {"name": name, "slot": slot, "image": f"{name}.png", "height": cfg["height"],
            "scale": round(scale, 5), "colors": int(cfg["colors"]), "frames": meta_frames,
            "anims": anims, "fps": cfg["fps"]}
    (out / f"{name}.json").write_text(json.dumps(meta, indent=1))
    print(f"{name}: {len(meta_frames)} frames, {len(anims)} anims, atlas {aw}x{ah}, scale {scale:.3f}, slot {slot}")
    return meta


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--art", default="art", type=Path)
    ap.add_argument("--out", default="web/assets/sprites", type=Path)
    ap.add_argument("names", nargs="*")
    a = ap.parse_args()
    dirs = [a.art / n for n in a.names] if a.names else sorted(p for p in a.art.iterdir() if p.is_dir())
    index_path = a.out / "index.json"
    index = json.loads(index_path.read_text()) if index_path.exists() else {"characters": {}}
    for d in dirs:
        meta = import_character(d, a.out)
        index["characters"][meta["name"]] = {"json": f"{meta['name']}.json", "slot": meta["slot"]}
    a.out.mkdir(parents=True, exist_ok=True)
    index_path.write_text(json.dumps(index, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
