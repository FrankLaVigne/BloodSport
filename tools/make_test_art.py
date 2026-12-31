#!/usr/bin/env python3
"""Makes deliberately crude green-screen test frames so the sprite pipeline can be exercised
end to end before real artwork exists. Output: art-test/rivet/*.png (+ import.json).

    .venv/bin/python tools/make_test_art.py && \
    .venv/bin/python tools/import_sprites.py --art art-test --out web/assets/sprites-test
Then open http://localhost:8137/?sprites=test
"""
import json
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

OUT = Path("art-test/rivet")
W, H = 360, 480
GREEN = (0, 255, 0)


def limb(d, a, b, w, col):
    d.line([a, b], fill=col, width=w)
    r = w // 2
    for p in (a, b):
        d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=col)


def figure(arm_f, arm_b, leg_f, leg_b, lean=0.0, crouch=0.0, label="TEST"):
    """Angles in degrees from straight down; positive = toward facing (right)."""
    img = Image.new("RGB", (W, H), GREEN)
    d = ImageDraw.Draw(img)
    skin, dark, cloth, glove = (150, 96, 70), (60, 36, 28), (90, 40, 25), (190, 80, 30)
    hip = (180, 300 + crouch * 90)
    seg = lambda p, ang, ln: (p[0] + math.sin(math.radians(ang)) * ln, p[1] + math.cos(math.radians(ang)) * ln)
    knee_b = seg(hip, leg_b[0], 85); foot_b = seg(knee_b, leg_b[1], 85)
    limb(d, hip, knee_b, 34, dark); limb(d, knee_b, foot_b, 30, dark)
    chest = (hip[0] + math.sin(math.radians(lean)) * 120, hip[1] - math.cos(math.radians(lean)) * 120)
    sh = (chest[0] - 4, chest[1] + 10)
    el_b = seg(sh, arm_b[0], 62); hand_b = seg(el_b, arm_b[1], 62)
    limb(d, sh, el_b, 26, (110, 70, 52)); limb(d, el_b, hand_b, 24, (110, 70, 52))
    limb(d, hip, chest, 70, skin)
    d.rectangle([hip[0] - 36, hip[1] - 22, hip[0] + 36, hip[1] + 12], fill=cloth)
    head = (chest[0] + 6, chest[1] - 40)
    d.ellipse([head[0] - 28, head[1] - 32, head[0] + 28, head[1] + 32], fill=skin)
    d.rectangle([head[0] - 28, head[1] - 18, head[0] + 28, head[1] - 8], fill=glove)
    knee_f = seg(hip, leg_f[0], 85); foot_f = seg(knee_f, leg_f[1], 85)
    limb(d, hip, knee_f, 36, cloth); limb(d, knee_f, foot_f, 32, cloth)
    el_f = seg(sh, arm_f[0], 62); hand_f = seg(el_f, arm_f[1], 62)
    limb(d, sh, el_f, 28, skin); limb(d, el_f, hand_f, 26, skin)
    d.ellipse([hand_f[0] - 20, hand_f[1] - 20, hand_f[0] + 20, hand_f[1] + 20], fill=glove)
    d.text((hip[0] - 14, hip[1] - 16), label, fill=(255, 255, 255))
    # a little sensor noise, as a camera-captured frame would have
    return img.filter(ImageFilter.GaussianBlur(0.6))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    frames = {}
    for i in range(4):
        b = math.sin(i / 4 * math.tau) * 4
        frames[f"idle_{i:02d}"] = figure((-150 + b, 160), (-140, 170), (12, 2), (-14, -6), lean=6 + b * 0.3)
    for i in range(4):
        s = math.sin(i / 4 * math.tau) * 26
        frames[f"walk_{i:02d}"] = figure((-150, 160), (-140, 170), (12 + s, 2 + s), (-12 - s, -6 - s), lean=8)
    frames["jab_00"] = figure((-120, 150), (-140, 170), (14, 2), (-16, -6), lean=10)
    frames["jab_01"] = figure((-90, -90), (-140, 170), (14, 2), (-16, -6), lean=14)
    frames["jab_02"] = figure((-110, 120), (-140, 170), (14, 2), (-16, -6), lean=10)
    frames["block_00"] = figure((-170, 175), (-165, 178), (8, 0), (-20, -10), lean=-4)
    frames["crouch_00"] = figure((-140, 150), (-130, 160), (80, -30), (40, -80), lean=30, crouch=0.6)
    for name, img in frames.items():
        img.save(OUT / f"{name}.png")
    (OUT / "import.json").write_text(json.dumps({"key": "#00ff00", "tolerance": 110, "height": 104, "colors": 32, "slot": 0}, indent=1))
    print(f"wrote {len(frames)} test frames to {OUT}")


if __name__ == "__main__":
    main()
