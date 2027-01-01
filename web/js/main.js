import { loadEngine } from "./engine.js";
import { createInput } from "./input.js";
import { createRenderer, W, H, CHARACTERS } from "./render.js";
import { createAudio } from "./audio.js";

const STEP_MS = 1000 / 60;
const canvas = document.getElementById("screen");
canvas.width = W; canvas.height = H;

function fit() {
  const s = Math.max(1, Math.floor(Math.min(innerWidth / W, innerHeight / H)));
  canvas.style.width = `${W * s}px`; canvas.style.height = `${H * s}px`;
}
addEventListener("resize", fit); fit();

const engine = await loadEngine();
const C = engine.C;
const input = createInput(C);
const gfx = createRenderer(canvas, C);
const sfx = createAudio();
const det = engine.verifyDeterminism();
// Imported art (tools/import_sprites.py). ?sprites=test loads the pipeline's test atlas; ?sprites=off forces silhouettes.
const spriteSet = new URLSearchParams(location.search).get("sprites");
if (spriteSet !== "off") {
  const loadedSprites = await gfx.loadSprites(spriteSet === "test" ? "assets/sprites-test/" : "assets/sprites/");
  console.log("[bloodsport] sprites", loadedSprites.length ? loadedSprites.join(" ") : "none (silhouette rig)");
}
console.log("[bloodsport] determinism", det);

const LEVELS = ["EASY", "NORMAL", "HARD"];
const ui = { screen: "title", menu: 0, mode: 1, level: 1, pick: [0, 1], ready: [false, false], debug: false, paused: false, frame: 0, demo: false, idle: 0 };
const MENU = ["1 PLAYER  VS  CPU", "2 PLAYERS", "CPU  VS  CPU"]; // + the CPU level line
const DEMO_AFTER = 60 * 12;      // title idle time before the attract demo starts (frames)
const DEMO_HOLD_END = 60 * 4;    // how long the demo lingers on the match result
let prevAny = false;
let prevKeys = new Set();
let prevBits = { p1: 0, p2: 0 };
let stepTimes = [];
let lastPhase = -1;
const lastStates = [0, 0];
window.bloodsport = { engine, ui, det }; // handy from the devtools console

function edge(code) { return input.isDown(code) && !prevKeys.has(code); }
function edgeBit(bits, prev, bit) { return (bits & bit) && !(prev & bit); }

function startFight(level = ui.level) {
  engine.init(ui.mode, (Date.now() & 0x7fffffff) | 1);
  engine.options(ui.mode, level, ui.pick[0], ui.pick[1]);
  gfx.resetFx();
  ui.screen = "fight"; ui.paused = false;
  lastPhase = -1;
}

/** Mode 2 with random sides: used by the CPU VS CPU menu item and by the attract demo. */
function startCpuVsCpu(demo) {
  ui.mode = 2; ui.demo = demo;
  ui.pick = Math.random() < 0.5 ? [0, 1] : [1, 0];
  startFight(demo ? 2 : ui.level);
}

function toTitle() { ui.screen = "title"; ui.paused = false; ui.demo = false; ui.idle = 0; }

// ---------------------------------------------------------------- per-screen updates (60 Hz)

function updateTitle(b) {
  const up = edgeBit(b.p1 | b.p2, prevBits.p1 | prevBits.p2, C.IN_UP), down = edgeBit(b.p1 | b.p2, prevBits.p1 | prevBits.p2, C.IN_DOWN);
  const n = MENU.length + 1;
  if (b.p1 | b.p2 || input.any()) ui.idle = 0; else if (++ui.idle >= DEMO_AFTER) { startCpuVsCpu(true); return; }
  if (up) { ui.menu = (ui.menu + n - 1) % n; sfx.menu(); }
  if (down) { ui.menu = (ui.menu + 1) % n; sfx.menu(); }
  const lr = edgeBit(b.p1 | b.p2, prevBits.p1 | prevBits.p2, C.IN_LEFT) || edgeBit(b.p1 | b.p2, prevBits.p1 | prevBits.p2, C.IN_RIGHT);
  const ok = edgeBit(b.p1 | b.p2, prevBits.p1 | prevBits.p2, C.IN_START) || edgeBit(b.p1 | b.p2, prevBits.p1 | prevBits.p2, C.IN_PUNCH);
  if (ui.menu === 3 && (lr || ok)) { ui.level = (ui.level + (edgeBit(b.p1 | b.p2, prevBits.p1 | prevBits.p2, C.IN_LEFT) ? 2 : 1)) % 3; sfx.menu(); return; }
  if (ok && ui.menu === 2) { sfx.announce(); startCpuVsCpu(false); return; }
  if (ok) { ui.mode = ui.menu === 0 ? 1 : 0; ui.screen = "select"; ui.ready = [false, false]; ui.pick = [0, 1]; sfx.announce(); }
}

function updateSelect(b) {
  for (const [i, who] of [[0, "p1"], [1, "p2"]]) {
    if (i === 1 && ui.mode === 1) continue;
    const cur = b[who], prev = prevBits[who];
    if (!ui.ready[i]) {
      if (edgeBit(cur, prev, C.IN_LEFT) || edgeBit(cur, prev, C.IN_RIGHT)) { ui.pick[i] = (ui.pick[i] + 1) % CHARACTERS.length; sfx.menu(); }
      if (edgeBit(cur, prev, C.IN_PUNCH) || edgeBit(cur, prev, C.IN_START)) { ui.ready[i] = true; sfx.hit(false); }
    } else if (edgeBit(cur, prev, C.IN_KICK)) ui.ready[i] = false;
  }
  if (ui.mode === 1) { ui.pick[1] = ui.pick[0] === 0 ? 1 : 0; ui.ready[1] = ui.ready[0]; }
  if (ui.ready[0] && ui.ready[1]) startFight();
}

function updateFight(b) {
  if (ui.demo) {
    // Attract mode: any key or button returns to the title; otherwise the CPUs play one match.
    const any = input.any();
    if (any && !prevAny) { toTitle(); return; }
    b = { p1: 0, p2: 0 };
    const g = engine.snapshot();
    if (g.phase === C.PH_MATCH_OVER && g.phase_t > DEMO_HOLD_END) { toTitle(); return; }
  }
  if (edge("KeyP")) ui.paused = !ui.paused;
  if (ui.paused) return;
  if (edge("KeyR")) { engine.restart(); gfx.resetFx(); }
  const t0 = performance.now();
  engine.step(b.p1, b.p2);
  stepTimes.push(performance.now() - t0); if (stepTimes.length > 120) stepTimes.shift();
  const s = engine.snapshot();
  // sounds follow engine events
  if (s.event_t === 12) s.event === C.EV_BLOCK ? sfx.block() : sfx.hit(s.shake >= 10);
  for (const f of [s.p1, s.p2]) if (f.state === C.ST_ATTACK && f.state_t === 1) sfx.whoosh();
  for (const [i, f] of [[0, s.p1], [1, s.p2]]) { if (f.state === C.ST_DOWN && lastStates[i] === C.ST_FALL) sfx.fall(); lastStates[i] = f.state; }
  if (s.phase !== lastPhase) {
    if (s.phase === C.PH_INTRO) setTimeout(sfx.announce, 50);
    if (s.phase === C.PH_FINISH && (s.p1.health === 0 || s.p2.health === 0)) sfx.ko();
    lastPhase = s.phase;
  }
}

function tick() {
  const b = input.sample();
  ui.frame++;
  if (edge("Escape")) toTitle();
  if (edge("F1") || edge("Backquote")) ui.debug = !ui.debug;
  sfx.music(ui.screen === "fight" ? "fight" : "menu");
  if (ui.screen === "title") updateTitle(b);
  else if (ui.screen === "select") updateSelect(b);
  else updateFight(b);
  prevBits = b;
  prevAny = input.any();
  prevKeys = new Set([...["KeyP", "KeyR", "Escape", "F1", "Backquote"].filter((k) => input.isDown(k))]);
}

// ---------------------------------------------------------------- drawing

function drawTitle() {
  gfx.background(ui.frame);
  const ctx = gfx.ctx;
  ctx.fillStyle = "rgba(0,0,0,0.45)"; ctx.fillRect(0, 0, W, H);
  const flick = 0.85 + Math.sin(ui.frame * 0.3) * 0.05 + (Math.random() < 0.03 ? -0.3 : 0);
  ctx.globalAlpha = flick;
  gfx.text("BLOODSPORT", 192, 62, 46, "#b3000f", { lw: 8 });
  ctx.globalAlpha = 1;
  gfx.text("AN ORIGINAL ARCADE FIGHTER · ENGINE WRITTEN IN BLOOD", 192, 92, 8.5, "#d8c8b0", { weight: 400, lw: 2.5 });
  const items = [...MENU, `CPU LEVEL: ${LEVELS[ui.level]}`];
  items.forEach((it, i) => gfx.text((ui.menu === i ? "▶ " : "  ") + it, 192, 110 + i * 16, 12, ui.menu === i ? "#ffd34d" : "#9a8a78", { lw: 3 }));
  gfx.text("P1  WASD · F PUNCH · G KICK · H BLOCK", 192, 184, 8, "#d8c8b0", { weight: 400, lw: 2.5 });
  gfx.text("P2  ARROWS · , PUNCH · . KICK · / BLOCK", 192, 195, 8, "#d8c8b0", { weight: 400, lw: 2.5 });
  gfx.text("ENTER START · ESC MENU · P PAUSE · F1 HITBOXES · GAMEPADS OK", 192, 206, 7, "#a89880", { weight: 400, lw: 2 });
  const okTxt = det.ok === true ? `WASM REPLAY MATCHES NATIVE (${det.frames} FRAMES, ${det.ms.toFixed(0)} MS)` : det.ok === false ? "WASM REPLAY MISMATCH — SEE CONSOLE" : "";
  gfx.text(okTxt, 192, 217, 6.5, det.ok === false ? "#ff5050" : "#6fc27c", { weight: 400, lw: 2 });
}

function drawSelect() {
  gfx.background(ui.frame);
  const ctx = gfx.ctx;
  ctx.fillStyle = "rgba(0,0,0,0.5)"; ctx.fillRect(0, 0, W, H);
  gfx.text("CHOOSE YOUR FIGHTER", 192, 22, 20, "#ffe7a0");
  for (let i = 0; i < 2; i++) {
    const x = i ? 284 : 100;
    const ch = CHARACTERS[ui.pick[i]];
    ctx.fillStyle = "rgba(20,10,6,0.85)"; ctx.fillRect(x - 70, 40, 140, 150);
    ctx.strokeStyle = ui.ready[i] ? "#ffd34d" : "#5a3a28"; ctx.lineWidth = 2; ctx.strokeRect(x - 70, 40, 140, 150);
    gfx.portrait(ui.pick[i], x, 172, 1.25, ui.frame, i ? -1 : 1, ui.ready[i] || (ui.frame >> 4) & 1);
    gfx.text(ch.name, x, 52, 16, ch.rim, { lw: 4 });
    gfx.text(ch.bio, x, 182, 6.5, "#d8c8b0", { weight: 700, lw: 2 });
    const who = i === 0 ? "P1" : ui.mode === 1 ? "CPU" : "P2";
    gfx.text(ui.ready[i] ? `${who} READY` : `${who}: ◀ ▶ · PUNCH`, x, 202, 8, ui.ready[i] ? "#ffd34d" : "#9a8a78", { lw: 2 });
  }
  gfx.text("VS", 192, 110, 26, "#b3000f", { lw: 6 });
}

function drawFight() {
  const s = engine.snapshot();
  let info = [];
  if (ui.debug) {
    const avg = stepTimes.reduce((a, b) => a + b, 0) / Math.max(1, stepTimes.length);
    const worst = Math.max(0, ...stepTimes);
    info = [
      `frame ${s.frame}  phase ${s.phase}  hitstop ${s.hitstop}  checksum ${engine.checksum().toString(16)}`,
      `bs_step avg ${(avg * 1000).toFixed(1)} us  worst ${(worst * 1000).toFixed(1)} us  fps ${fps.toFixed(0)}`,
      `p1 st ${s.p1.state}/${s.p1.state_t} mv ${s.p1.move_id} hp ${s.p1.health}   p2 st ${s.p2.state}/${s.p2.state_t} mv ${s.p2.move_id} hp ${s.p2.health}`,
      `replay check: ${det.ok ? "native == wasm" : "MISMATCH"}  pads ${input.pads().length}`,
    ];
  }
  gfx.frame(s, { debug: ui.debug, boxes: ui.debug ? engine.boxes() : null, info });
  if (ui.demo) {
    if ((ui.frame >> 5) & 1) gfx.text("DEMO PLAY", 192, 196, 14, "#ffd34d", { lw: 3 });
    else gfx.text("PRESS ANY KEY", 192, 196, 14, "#f0e6d0", { lw: 3 });
  } else if (s.mode === 2 && s.phase !== C.PH_MATCH_OVER) gfx.text("CPU VS CPU · ESC FOR MENU", 192, 214, 7, "#a89880", { weight: 400, lw: 2 });
  if (ui.paused) { gfx.ctx.fillStyle = "rgba(0,0,0,0.5)"; gfx.ctx.fillRect(0, 0, W, H); gfx.text("PAUSED", 192, 100, 30, "#ffe7a0"); }
}

// ---------------------------------------------------------------- fixed-step loop

let acc = 0, last = performance.now(), fps = 60, fpsAcc = 0, fpsFrames = 0;
function loop(now) {
  const dt = Math.min(100, now - last); last = now;
  acc += dt; fpsAcc += dt; fpsFrames++;
  if (fpsAcc > 500) { fps = (fpsFrames * 1000) / fpsAcc; fpsAcc = 0; fpsFrames = 0; }
  let steps = 0;
  while (acc >= STEP_MS && steps < 6) { tick(); acc -= STEP_MS; steps++; }
  if (ui.screen === "title") drawTitle(); else if (ui.screen === "select") drawSelect(); else drawFight();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
document.getElementById("loading")?.remove();
