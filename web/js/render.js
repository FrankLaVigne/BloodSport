// Canvas renderer. Draws whatever state the Blood engine reports; it never changes game rules.
// Logical resolution is 384x224 (arcade-like), scaled up with nearest-neighbour filtering.

export const W = 384, H = 224;

export const CHARACTERS = [
  {
    name: "RIVET", bio: "Foundry brawler. Hits like a drop hammer.",
    body: "#24160f", skin: "#3b2418", rim: "#ff8a3d", accent: "#c4561c", alt: "#7a1f12",
    limb: 11, torsoW: 22, head: 8.5, mass: 1.1,
  },
  {
    name: "VESPER", bio: "Night-shift welder. Fast hands, faster feet.",
    body: "#0f171c", skin: "#1b2a31", rim: "#5ff2df", accent: "#2fc4b2", alt: "#8b2be2",
    limb: 9, torsoW: 18, head: 8, mass: 0.9,
  },
];

const rad = (d) => (d * Math.PI) / 180;
const lerp = (a, b, t) => a + (b - a) * t;
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

// ---------------------------------------------------------------- arena (drawn once, then animated layers)

function buildArena() {
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#0b0605"); sky.addColorStop(0.55, "#1c0e09"); sky.addColorStop(1, "#2b150c");
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  // riveted steel plates on the back wall
  for (let y = 18; y < 176; y += 30) {
    for (let x = (y / 30) % 2 ? -24 : 0; x < W; x += 48) {
      const shade = 22 + Math.floor(hash(x * 3 + y) * 14);
      g.fillStyle = `rgb(${shade + 8},${shade},${shade - 4})`;
      g.fillRect(x + 1, y + 1, 46, 28);
      g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(x + 1, y + 27, 46, 2);
      g.fillStyle = "rgba(255,200,150,0.06)"; g.fillRect(x + 1, y + 1, 46, 1);
      g.fillStyle = "#4a3a30";
      for (const [rx, ry] of [[4, 4], [43, 4], [4, 25], [43, 25]]) g.fillRect(x + rx, y + ry, 2, 2);
      if (hash(x + y * 7) > 0.8) { g.fillStyle = "rgba(120,50,20,0.25)"; g.fillRect(x + 8, y + 10, 18, 12); } // rust
    }
  }
  // furnace mouth
  g.fillStyle = "#0a0503"; g.fillRect(142, 74, 100, 104);
  const fire = g.createLinearGradient(0, 84, 0, 176);
  fire.addColorStop(0, "#ffcf6a"); fire.addColorStop(0.4, "#ff7a1a"); fire.addColorStop(1, "#7a1a05");
  g.fillStyle = fire; g.fillRect(150, 84, 84, 92);
  g.fillStyle = "#140906";
  for (let x = 150; x < 234; x += 12) g.fillRect(x, 84, 3, 92); // grate bars
  g.fillStyle = "#3a2a22"; g.fillRect(136, 68, 112, 8); g.fillRect(136, 68, 8, 112); g.fillRect(240, 68, 8, 112);
  g.fillStyle = "#e0b000"; for (let x = 140; x < 246; x += 10) { g.fillRect(x, 70, 5, 4); }
  // pipes
  g.fillStyle = "#2d2420"; g.fillRect(20, 0, 12, 178); g.fillRect(352, 0, 12, 178); g.fillRect(0, 44, W, 9);
  g.fillStyle = "rgba(255,170,110,0.12)"; g.fillRect(22, 0, 3, 178); g.fillRect(354, 0, 3, 178); g.fillRect(0, 45, W, 2);
  for (const vx of [26, 358]) { g.fillStyle = "#6b1d10"; g.fillRect(vx - 7, 120, 14, 4); g.fillRect(vx - 1, 116, 2, 12); }
  // catwalk
  g.fillStyle = "#16100d"; g.fillRect(0, 60, 130, 5); g.fillRect(254, 60, 130, 5);
  for (let x = 4; x < 130; x += 14) g.fillRect(x, 52, 2, 9);
  for (let x = 258; x < W; x += 14) g.fillRect(x, 52, 2, 9);
  g.fillRect(0, 51, 130, 2); g.fillRect(254, 51, 130, 2);
  // floor: grating with perspective
  const floor = g.createLinearGradient(0, 178, 0, H);
  floor.addColorStop(0, "#1a110c"); floor.addColorStop(1, "#060403");
  g.fillStyle = floor; g.fillRect(0, 178, W, H - 178);
  g.strokeStyle = "rgba(255,160,90,0.10)"; g.lineWidth = 1;
  for (let i = -12; i <= 12; i++) { g.beginPath(); g.moveTo(192 + i * 18, 178); g.lineTo(192 + i * 40, H); g.stroke(); }
  for (const y of [182, 188, 196, 206, 218]) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(W, y + 0.5); g.stroke(); }
  // hazard stripes at the walls
  for (const [x0, x1] of [[0, 22], [362, W]]) {
    for (let y = 178; y < H; y += 6) { g.fillStyle = (y / 6) % 2 ? "#c9a000" : "#141010"; g.fillRect(x0, y, x1 - x0, 6); }
  }
  return c;
}

// ---------------------------------------------------------------- fighter rig

const LIMB = { thigh: 26, shin: 26, upper: 19, fore: 19, torso: 34 };

/** Target pose (absolute segment angles in degrees: 0 = straight down, 90 = forward, 180 = up). */
function targetPose(f, C, frame) {
  const t = f.state_t;
  const S = C;
  const guard = { fa: [38, 125], ba: [22, 112] };
  const stand = { fl: [14, 2], bl: [-16, -8] };
  let p = { torso: 6, head: 0, ...guard, ...stand, hip: null, rot: 0, lift: 0 };
  const bob = Math.sin((frame + f.character * 17) * 0.09) * 1.5;
  const crouchLegs = { fl: [96, -40], bl: [52, -96] };
  switch (f.state) {
    case S.ST_IDLE: p.torso += bob; p.fa = [38 + bob, 125]; break;
    case S.ST_WALK: {
      const dir = Math.sign(f.vx * f.facing) || 1;
      const ph = t * 0.22 * dir;
      p.fl = [14 + Math.sin(ph) * 24, 2 + Math.sin(ph) * 24 - Math.max(0, Math.sin(ph + 1.4)) * 28];
      p.bl = [-12 - Math.sin(ph) * 24, -8 - Math.sin(ph) * 24 - Math.max(0, Math.sin(ph + 4.5)) * 28];
      p.torso = 8 + Math.sin(ph * 2) * 1.5;
      break;
    }
    case S.ST_CROUCH: Object.assign(p, crouchLegs, { torso: 40, fa: [62, 140], ba: [48, 128] }); break;
    case S.ST_BLOCK:
      if (f.crouching) Object.assign(p, crouchLegs, { torso: 30, fa: [78, 168], ba: [66, 160] });
      else Object.assign(p, { torso: -3, fa: [72, 168], ba: [60, 162] });
      break;
    case S.ST_BLOCKSTUN:
      if (f.crouching) Object.assign(p, crouchLegs, { torso: 22, fa: [78, 168], ba: [66, 160] });
      else Object.assign(p, { torso: -10, fa: [70, 168], ba: [58, 160], fl: [6, 0], bl: [-22, -12] });
      break;
    case S.ST_JUMP: {
      const rising = f.vy > 0;
      Object.assign(p, { fl: rising ? [72, -38] : [48, -10], bl: rising ? [38, -64] : [10, -40], fa: [70, 150], ba: [50, 140], torso: 10 });
      p.hip = 46;
      break;
    }
    case S.ST_ATTACK: p = attackPose(f, S, p, crouchLegs); break;
    case S.ST_HITSTUN: {
      const k = Math.min(1, t / 4);
      Object.assign(p, { torso: lerp(6, -24, k), head: -18 * k, fa: [-10, 40], ba: [-36, 8], fl: [22, 10], bl: [-28, -14] });
      break;
    }
    case S.ST_FALL: Object.assign(p, { rot: -40 - Math.min(t * 5, 50), fa: [140, 200], ba: [110, 170], fl: [40, 20], bl: [10, -10], torso: 0 }); p.hip = 36; break;
    case S.ST_DOWN:
    case S.ST_KO:
      if (f.state === S.ST_KO && f.health > 0) {
        // beaten on time: on one knee, slumped
        Object.assign(p, { torso: 48, head: 30, fa: [8, 4], ba: [-6, -4], fl: [92, -6], bl: [40, -100] });
      } else {
        Object.assign(p, { rot: -90, torso: 0, head: 10, fa: [160, 190], ba: [130, 170], fl: [6, 0], bl: [-8, -2] });
        p.hip = 9;
      }
      break;
    case S.ST_WIN: Object.assign(p, { torso: -4, fa: [176, 182], ba: [18, 70], fl: [20, 6], bl: [-22, -6] }); break;
  }
  return p;
}

function attackPose(f, S, p, crouchLegs) {
  const MV = [null, "jab", "kick", "uppercut", "sweep", "airPunch", "airKick"][f.move_id];
  const t = f.state_t;
  const ph = phase(f, S);
  switch (MV) {
    case "jab": p.torso = 12; p.fa = ph === 1 ? [90, 90] : ph === 0 ? [60, 110] : [70, 110]; break;
    case "kick": p.torso = ph === 1 ? -20 : -8; p.fl = ph === 1 ? [102, 96] : ph === 0 ? [70, -20] : [60, 20]; p.bl = [-4, 0]; break;
    case "uppercut":
      if (ph === 0) Object.assign(p, crouchLegs, { torso: 30, fa: [20, 100] });
      else Object.assign(p, { torso: ph === 1 ? -2 : 4, fa: [176, 180], ba: [10, 60], fl: [8, 0], bl: [-10, -4], lift: ph === 1 ? 4 : 0 });
      break;
    case "sweep": Object.assign(p, { torso: 52, fa: [80, 40], ba: [60, 20], bl: [64, -104], fl: ph === 1 ? [92, 88] : [80, 20] }); p.hip = 15; break;
    case "airPunch": Object.assign(p, { fl: [60, -30], bl: [30, -60], torso: 16, fa: ph >= 1 ? [118, 124] : [70, 150] }); p.hip = 46; break;
    case "airKick": Object.assign(p, { fl: ph >= 1 ? [124, 128] : [80, -20], bl: [24, -50], torso: -6, fa: [50, 120] }); p.hip = 46; break;
  }
  return p;
}

/** 0 = startup, 1 = active, 2 = recovery (frame data mirrored from the Blood move table via consts). */
function phase(f, S) {
  const fd = MOVE_FRAMES[f.move_id];
  if (!fd) return 2;
  if (f.state_t < fd[0]) return 0;
  if (f.state_t < fd[0] + fd[1]) return 1;
  return 2;
}

// Startup/active frame counts, for posing only. Hitboxes and damage come from the engine; the
// debug overlay (F1) draws the engine's real boxes so any drift here would be visible.
const MOVE_FRAMES = { 1: [4, 3], 2: [7, 4], 3: [6, 4], 4: [7, 4], 5: [3, 7], 6: [4, 9] };

function blendPose(prev, next, k) {
  if (!prev) return next;
  const out = { ...next };
  for (const key of ["torso", "head", "rot", "lift"]) out[key] = lerp(prev[key], next[key], k);
  for (const key of ["fa", "ba", "fl", "bl"]) out[key] = [lerp(prev[key][0], next[key][0], k), lerp(prev[key][1], next[key][1], k)];
  out.hip = next.hip == null ? null : prev.hip == null ? next.hip : lerp(prev.hip, next.hip, k);
  return out;
}

const seg = (ang, len) => [Math.sin(rad(ang)) * len, -Math.cos(rad(ang)) * len]; // y-up vector

function solve(p) {
  const legH = (l) => -(seg(l[0], LIMB.thigh)[1] + seg(l[1], LIMB.shin)[1]);
  const hipY = p.hip != null ? p.hip : Math.max(legH(p.fl), legH(p.bl), 8) + p.lift;
  const hip = [0, hipY];
  const tv = [Math.sin(rad(p.torso)) * LIMB.torso, Math.cos(rad(p.torso)) * LIMB.torso];
  const chest = [hip[0] + tv[0], hip[1] + tv[1]];
  const hv = [Math.sin(rad(p.torso + p.head)) * 12, Math.cos(rad(p.torso + p.head)) * 12];
  const head = [chest[0] + hv[0], chest[1] + hv[1]];
  const limb = (base, a, l1, l2) => { const j = [base[0] + seg(a[0], l1)[0], base[1] + seg(a[0], l1)[1]]; const e = [j[0] + seg(a[1], l2)[0], j[1] + seg(a[1], l2)[1]]; return [base, j, e]; };
  const sh = [chest[0] - tv[0] * 0.08, chest[1] - tv[1] * 0.08];
  return {
    hip, chest, head,
    fa: limb(sh, p.fa, LIMB.upper, LIMB.fore), ba: limb([sh[0] - 2, sh[1]], p.ba, LIMB.upper, LIMB.fore),
    fl: limb(hip, p.fl, LIMB.thigh, LIMB.shin), bl: limb([hip[0] - 2, hip[1]], p.bl, LIMB.thigh, LIMB.shin),
  };
}

// ---------------------------------------------------------------- the renderer

export function createRenderer(canvas, C) {
  const ctx = canvas.getContext("2d");
  const arena = buildArena();
  const poses = [null, null];
  const particles = [];
  const ghost = [1000, 1000];
  let lastEventT = 0;

  const toScreen = (x, y) => [x / C.FX, C.FLOOR_Y - y / C.FX];

  function drawLimbChain(pts, w, fill, rim, sx, sy, dir, rot, ox, oy) {
    const tr = (pt) => {
      const cs = Math.cos(rad(rot)), sn = Math.sin(rad(rot));
      const x = pt[0] * cs - pt[1] * sn, y = pt[0] * sn + pt[1] * cs;
      return [sx + (x + ox) * dir, sy - (y + oy)];
    };
    const q = pts.map(tr);
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.strokeStyle = fill; ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]); for (const r of q.slice(1)) ctx.lineTo(r[0], r[1]); ctx.stroke();
    ctx.strokeStyle = rim; ctx.lineWidth = Math.max(1, w * 0.22);
    ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1] - w * 0.3); for (const r of q.slice(1)) ctx.lineTo(r[0], r[1] - w * 0.3); ctx.stroke();
    return q;
  }

  // ------------------------------------------------ imported sprite atlases (tools/import_sprites.py)
  const sprites = {}; // engine character slot -> { img, meta }
  const ATTACK_ANIMS = [null, "jab", "kick", "uppercut", "sweep", "air_punch", "air_kick"];
  function spriteAnim(f) {
    switch (f.state) {
      case C.ST_IDLE: return "idle";
      case C.ST_WALK: return "walk";
      case C.ST_CROUCH: return "crouch";
      case C.ST_JUMP: return "jump";
      case C.ST_BLOCK: case C.ST_BLOCKSTUN: return f.crouching ? "crouch_block" : "block";
      case C.ST_ATTACK: return ATTACK_ANIMS[f.move_id];
      case C.ST_HITSTUN: return "hitstun";
      case C.ST_FALL: return "fall";
      case C.ST_DOWN: return "down";
      case C.ST_KO: return f.health > 0 ? "ko" : "down";
      case C.ST_WIN: return "win";
    }
    return "idle";
  }
  /** Draws an imported sprite frame; false when this character/animation has no art yet. */
  function drawSprite(f, frame, flash) {
    const sp = sprites[f.character];
    if (!sp) return false;
    const anim = spriteAnim(f);
    const list = sp.meta.anims[anim];
    if (!list || !list.length) return false;
    let i;
    if (f.state === C.ST_ATTACK) {
      const ph = phase(f, C), n = list.length;
      i = n === 1 ? 0 : ph === 0 ? 0 : ph === 1 ? Math.floor(n / 2) : n - 1;
    } else {
      const fps = sp.meta.fps[anim] || (anim === "walk" ? 10 : 7);
      const loop = !["fall", "down", "ko", "win", "jump"].includes(anim);
      const k = Math.floor((loop ? frame : f.state_t) * fps / 60);
      i = loop ? k % list.length : Math.min(list.length - 1, k);
    }
    const fr = sp.meta.frames[list[i]];
    const [sx, sy] = toScreen(f.x, f.y);
    ctx.save();
    ctx.translate(Math.round(sx), Math.round(sy));
    if (f.facing < 0) ctx.scale(-1, 1);
    if (flash) ctx.filter = "brightness(3) saturate(0)";
    ctx.drawImage(sp.img, fr.x, fr.y, fr.w, fr.h, -fr.ax, -fr.ay, fr.w, fr.h);
    ctx.restore();
    return true;
  }

  function drawFighter(f, idx, frame, hitFlash) {
    const ch = CHARACTERS[f.character] || CHARACTERS[0];
    const target = targetPose(f, C, frame);
    const k = f.state === C.ST_ATTACK || f.state === C.ST_HITSTUN ? 0.7 : 0.38;
    const p = (poses[idx] = blendPose(poses[idx], target, k));
    const sk = solve(p);
    const [sx, sy] = toScreen(f.x, f.y);
    const dir = f.facing;
    const rot = p.rot;
    // ground shadow
    const h = f.y / C.FX;
    ctx.fillStyle = `rgba(0,0,0,${0.45 - Math.min(0.3, h / 300)})`;
    ctx.beginPath(); ctx.ellipse(sx, C.FLOOR_Y + 1, 20 - Math.min(10, h / 10), 4, 0, 0, Math.PI * 2); ctx.fill();
    const flash = hitFlash > 0 && (hitFlash & 2);
    if (drawSprite(f, frame, flash)) return;
    const body = flash ? "#f4f4f4" : ch.body;
    const skin = flash ? "#ffffff" : ch.skin;
    const rim = ch.rim;
    const w = ch.limb;
    const P = (pts, width, col) => drawLimbChain(pts, width, col, rim, sx, sy, dir, rot, 0, 0);
    P(sk.bl, w, shade(body, -0.35));
    P(sk.ba, w - 2, shade(skin, -0.35));
    // torso
    P([sk.hip, sk.chest], ch.torsoW, body);
    // belt / sash accent
    const beltA = [sk.hip[0] + (sk.chest[0] - sk.hip[0]) * 0.12, sk.hip[1] + (sk.chest[1] - sk.hip[1]) * 0.12];
    const beltB = [sk.hip[0] + (sk.chest[0] - sk.hip[0]) * 0.26, sk.hip[1] + (sk.chest[1] - sk.hip[1]) * 0.26];
    drawLimbChain([beltA, beltB], ch.torsoW + 1, ch.accent, ch.accent, sx, sy, dir, rot, 0, 0);
    // head
    const hq = drawLimbChain([sk.head, sk.head], ch.head * 2, skin, rim, sx, sy, dir, rot, 0, 0)[0];
    if (f.character === 0) { ctx.fillStyle = ch.accent; ctx.fillRect(hq[0] - 8, hq[1] - 4, 16, 3); } // headband
    else { ctx.fillStyle = ch.accent; ctx.fillRect(hq[0] - 3 + dir * 2, hq[1] - 2, 7, 2); } // visor slit
    P(sk.fl, w, body);
    const fa = P(sk.fa, w - 2, skin);
    // gloves
    ctx.fillStyle = flash ? "#fff" : ch.accent;
    ctx.beginPath(); ctx.arc(fa[2][0], fa[2][1], (w - 2) * 0.62, 0, Math.PI * 2); ctx.fill();
  }

  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const f = (v) => Math.max(0, Math.min(255, Math.round(v * (1 + amt))));
    return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  }

  function spawn(s) {
    const [x, y] = toScreen(s.event_x, s.event_y);
    if (s.event === C.EV_BLOCK) {
      for (let i = 0; i < 14; i++) particles.push({ x, y, vx: (Math.random() * 2 - 1) * 2.6, vy: (Math.random() * 2 - 1) * 2.6, life: 14, col: i % 2 ? "#bfe8ff" : "#ffffff", size: 1.5, g: 0 });
    } else if (s.event === C.EV_HIT || s.event === C.EV_KO) {
      for (let i = 0; i < 18; i++) particles.push({ x, y, vx: (Math.random() * 2 - 1) * 3.2, vy: (Math.random() * 2 - 1) * 3.2, life: 10, col: ["#ffffff", "#ffe080", "#ff8030"][i % 3], size: 1.6, g: 0 });
      for (let i = 0; i < 12; i++) particles.push({ x, y, vx: (Math.random() * 2 - 1) * 2.2 + (s.p1.x < s.p2.x ? 0.6 : -0.6), vy: -Math.random() * 3 - 0.5, life: 40, col: i % 2 ? "#a00010" : "#6a0008", size: 2.2, g: 0.18 });
    }
  }

  function drawParticles(frozen) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const q = particles[i];
      if (!frozen) { q.x += q.vx; q.y += q.vy; q.vy += q.g; q.life -= 1; if (q.g && q.y > C.FLOOR_Y) { q.y = C.FLOOR_Y; q.vx *= 0.3; q.vy = 0; } }
      if (q.life <= 0) { particles.splice(i, 1); continue; }
      ctx.fillStyle = q.col; ctx.globalAlpha = Math.min(1, q.life / 8);
      ctx.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size);
    }
    ctx.globalAlpha = 1;
  }

  function drawAmbient(frame) {
    // furnace flicker light
    const fl = 0.55 + Math.sin(frame * 0.21) * 0.08 + hash(Math.floor(frame / 3)) * 0.1;
    const glow = ctx.createRadialGradient(192, 130, 10, 192, 140, 230);
    glow.addColorStop(0, `rgba(255,120,30,${0.32 * fl})`); glow.addColorStop(1, "rgba(255,80,10,0)");
    ctx.globalCompositeOperation = "lighter"; ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = "source-over";
    // embers
    for (let i = 0; i < 26; i++) {
      const life = (frame * (0.4 + hash(i) * 0.6) + hash(i * 9) * 400) % 220;
      const x = 150 + hash(i * 3) * 84 + Math.sin((frame + i * 40) * 0.05) * 10;
      const y = 176 - life;
      ctx.fillStyle = `rgba(255,${150 + Math.floor(hash(i) * 80)},60,${Math.max(0, 1 - life / 220)})`;
      ctx.fillRect(x, y, 1, 1);
    }
    // chains
    for (const [cx, len, phs] of [[86, 46, 0], [300, 60, 1.7]]) {
      const sw = Math.sin(frame * 0.03 + phs) * 4;
      ctx.strokeStyle = "#0c0806"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx, 0); ctx.quadraticCurveTo(cx + sw * 0.5, len / 2, cx + sw, len); ctx.stroke();
      ctx.fillStyle = "#0c0806"; ctx.fillRect(cx + sw - 4, len, 8, 3); ctx.fillRect(cx + sw + 2, len, 2, 8);
    }
  }

  function vignette() {
    const v = ctx.createRadialGradient(W / 2, H / 2, 90, W / 2, H / 2, 260);
    v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,0.65)");
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
    // faint scanlines for the arcade monitor feel
    ctx.fillStyle = "rgba(0,0,0,0.12)";
    for (let y = 0; y < H; y += 2) ctx.fillRect(0, y, W, 1);
  }

  function text(str, x, y, size, fill, opts = {}) {
    ctx.font = `${opts.weight || 900} ${size}px Impact, "Arial Black", sans-serif`;
    ctx.textAlign = opts.align || "center"; ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.strokeStyle = opts.stroke || "#000"; ctx.lineWidth = opts.lw ?? Math.max(2, size / 6);
    ctx.strokeText(str, x, y);
    ctx.fillStyle = fill; ctx.fillText(str, x, y);
  }

  function bar(x, y, w, health, ghostV, right) {
    ctx.fillStyle = "#000"; ctx.fillRect(x - 2, y - 2, w + 4, 15);
    ctx.fillStyle = "#5a0000"; ctx.fillRect(x, y, w, 11);
    const gw = (w * ghostV) / C.MAX_HEALTH, hw = (w * health) / C.MAX_HEALTH;
    ctx.fillStyle = "#ffffff"; ctx.fillRect(right ? x + w - gw : x, y, gw, 11);
    const grad = ctx.createLinearGradient(0, y, 0, y + 11); grad.addColorStop(0, "#fff27a"); grad.addColorStop(1, "#d2a400");
    ctx.fillStyle = grad; ctx.fillRect(right ? x + w - hw : x, y, hw, 11);
    ctx.strokeStyle = "#c9a227"; ctx.lineWidth = 1; ctx.strokeRect(x - 0.5, y - 0.5, w + 1, 12);
  }

  function hud(s) {
    const n1 = CHARACTERS[s.p1.character].name, n2 = CHARACTERS[s.p2.character].name;
    for (let i = 0; i < 2; i++) { const hp = i ? s.p2.health : s.p1.health; ghost[i] = hp > ghost[i] ? hp : Math.max(hp, ghost[i] - 6); }
    bar(14, 10, 156, s.p1.health, ghost[0], false);
    bar(214, 10, 156, s.p2.health, ghost[1], true);
    text(s.mode === 2 ? `${n1} · CPU` : n1, 16, 30, 10, "#f0e6d0", { align: "left", lw: 3 });
    text(s.mode >= 1 ? `${n2} · CPU` : n2, 368, 30, 10, "#f0e6d0", { align: "right", lw: 3 });
    for (let i = 0; i < C.WINS_NEEDED; i++) {
      medal(16 + 60 + i * 10, 30, i < s.p1.wins);
      medal(368 - 60 - i * 10, 30, i < s.p2.wins);
    }
    const secs = Math.ceil(s.timer / 60);
    text(String(secs).padStart(2, "0"), 192, 17, 20, secs <= 10 && s.phase === C.PH_FIGHT && (s.frame >> 3) & 1 ? "#ff4040" : "#ffd34d", { lw: 4 });
  }

  function medal(x, y, on) {
    ctx.fillStyle = "#000"; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = on ? "#d4af37" : "#3a2a1a"; ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
    if (on) { ctx.fillStyle = "#000"; ctx.fillRect(x - 1.5, y - 1, 1, 1); ctx.fillRect(x + 0.5, y - 1, 1, 1); }
  }

  function announce(s) {
    const n = (w) => CHARACTERS[w === 1 ? s.p1.character : s.p2.character].name;
    if (s.phase === C.PH_INTRO) {
      if (s.phase_t < 64) text(`ROUND ${s.round}`, 192, 96, 30, "#ffe7a0");
      else text("FIGHT!", 192, 96, 38 + Math.max(0, 8 - (s.phase_t - 64)), "#ff2a1a", { lw: 6 });
    } else if (s.phase === C.PH_FIGHT && s.phase_t < 20 && s.round_winner === 0) {
      text("FIGHT!", 192, 96, 38, "#ff2a1a", { lw: 6 });
    } else if (s.phase === C.PH_FINISH) {
      const ko = s.p1.health === 0 || s.p2.health === 0;
      if (s.phase_t < 60) text(ko ? "K.O." : "TIME", 192, 92, 44, ko ? "#ff2a1a" : "#ffd34d", { lw: 7 });
      else if (s.round_winner === 3) text("DRAW", 192, 92, 32, "#ffe7a0");
      else {
        text(`${n(s.round_winner)} WINS`, 192, 88, 28, "#ffe7a0");
        const w = s.round_winner === 1 ? s.p1 : s.p2;
        if (w.damage_taken === 0) text("FLAWLESS", 192, 116, 20, "#ff2a1a");
      }
    } else if (s.phase === C.PH_MATCH_OVER) {
      if (s.match_winner === 3) text("DRAW GAME", 192, 82, 30, "#ffe7a0");
      else text(`${n(s.match_winner)} WINS THE MATCH`, 192, 82, 22, "#ffe7a0");
      if ((s.phase_t >> 4) & 1 && s.phase_t > 60) text("PRESS START  ·  ESC FOR MENU", 192, 112, 11, "#f0e6d0", { lw: 3 });
    }
  }

  function debug(boxes, info) {
    const R = (x0, y0, x1, y1, col) => {
      if (x1 === x0) return;
      const [a, b] = toScreen(x0, y1), [c, d] = toScreen(x1, y0);
      ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.strokeRect(a + 0.5, b + 0.5, c - a, d - b);
    };
    R(boxes.hurt1_x0, boxes.hurt1_y0, boxes.hurt1_x1, boxes.hurt1_y1, "#3cff6a");
    R(boxes.hurt2_x0, boxes.hurt2_y0, boxes.hurt2_x1, boxes.hurt2_y1, "#3cff6a");
    R(boxes.hit1_x0, boxes.hit1_y0, boxes.hit1_x1, boxes.hit1_y1, "#ff3030");
    R(boxes.hit2_x0, boxes.hit2_y0, boxes.hit2_x1, boxes.hit2_y1, "#ff3030");
    ctx.font = "8px monospace"; ctx.textAlign = "left"; ctx.textBaseline = "top";
    info.forEach((line, i) => { ctx.fillStyle = "rgba(0,0,0,0.6)"; ctx.fillRect(4, 40 + i * 9, ctx.measureText(line).width + 4, 9); ctx.fillStyle = "#9cff9c"; ctx.fillText(line, 6, 41 + i * 9); });
  }

  return {
    ctx, text, CHARACTERS,
    async loadSprites(base) {
      const index = await fetch(base + "index.json", { cache: "no-store", signal: AbortSignal.timeout(4000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!index) return [];
      const loaded = [];
      for (const [name, entry] of Object.entries(index.characters || {})) {
        if (entry.slot == null) continue;
        const meta = await fetch(base + entry.json, { cache: "no-store", signal: AbortSignal.timeout(4000) }).then((r) => r.json()).catch(() => null);
        if (!meta) continue;
        const img = await new Promise((res, rej) => {
          const im = new Image();
          const t = setTimeout(() => rej(new Error("sprite load timeout")), 5000);
          im.onload = () => { clearTimeout(t); res(im); };
          im.onerror = () => { clearTimeout(t); rej(new Error("sprite load failed: " + meta.image)); };
          im.src = base + meta.image;
        }).catch((e) => { console.warn("[bloodsport]", e.message); return null; });
        if (!img) continue;
        sprites[entry.slot] = { img, meta };
        loaded.push(`${name}:${Object.keys(meta.anims).join("/")}`);
      }
      return loaded;
    },
    resetFx() { particles.length = 0; poses[0] = poses[1] = null; ghost[0] = ghost[1] = 1000; },
    frame(s, opts) {
      const frozen = s.hitstop > 0 && s.phase === C.PH_FIGHT;
      if (s.event_t === 12 && s.event_t !== lastEventT) spawn(s);
      lastEventT = s.event_t;
      const amp = Math.min(6, s.shake) * 0.6;
      const ox = amp ? (hash(s.frame * 1.7) * 2 - 1) * amp : 0, oy = amp ? (hash(s.frame * 3.1) * 2 - 1) * amp : 0;
      ctx.save(); ctx.translate(Math.round(ox), Math.round(oy));
      ctx.drawImage(arena, 0, 0);
      drawAmbient(s.frame);
      const flash1 = s.p1.state === C.ST_HITSTUN || s.p1.state === C.ST_FALL ? 6 - Math.min(6, s.p1.state_t) : 0;
      const flash2 = s.p2.state === C.ST_HITSTUN || s.p2.state === C.ST_FALL ? 6 - Math.min(6, s.p2.state_t) : 0;
      // the attacker is drawn last so its strike reads on top
      const order = s.p2.state === C.ST_ATTACK && s.p1.state !== C.ST_ATTACK ? [0, 1] : [1, 0];
      for (const i of order) drawFighter(i ? s.p2 : s.p1, i, s.frame, i ? flash2 : flash1);
      drawParticles(frozen);
      ctx.restore();
      vignette();
      hud(s);
      announce(s);
      if (opts.debug) debug(opts.boxes, opts.info);
    },
    /** A big idle portrait for the character-select screen. */
    portrait(idx, x, y, scale, frame, facing, selected) {
      const ch = CHARACTERS[idx];
      const f = { state: C.ST_IDLE, state_t: frame, character: idx, x: 0, y: 0, vx: 0, vy: 0, facing, crouching: 0, health: 1000, move_id: 0 };
      const sk = solve(targetPose(f, C, frame));
      ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
      const P = (pts, w, col) => drawLimbChain(pts, w, col, selected ? ch.rim : shade(ch.rim, -0.5), 0, 0, facing, 0, 0, 0);
      P(sk.bl, ch.limb, shade(ch.body, -0.35)); P(sk.ba, ch.limb - 2, shade(ch.skin, -0.35));
      P([sk.hip, sk.chest], ch.torsoW, ch.body);
      const hq = P([sk.head, sk.head], ch.head * 2, ch.skin)[0];
      ctx.fillStyle = ch.accent;
      if (idx === 0) ctx.fillRect(hq[0] - 8, hq[1] - 4, 16, 3); else ctx.fillRect(hq[0] - 3 + facing * 2, hq[1] - 2, 7, 2);
      P(sk.fl, ch.limb, ch.body); const fa = P(sk.fa, ch.limb - 2, ch.skin);
      ctx.beginPath(); ctx.arc(fa[2][0], fa[2][1], (ch.limb - 2) * 0.62, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    },
    background(frame) { ctx.drawImage(arena, 0, 0); drawAmbient(frame); vignette(); },
  };
}
