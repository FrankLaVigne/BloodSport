// Thin wrapper over the Blood WebAssembly module. All game rules live in Blood; this file only
// allocates the state, steps it, and reads fields at the offsets in build/layout.json.

export async function loadEngine(base = "build/") {
  const [layout, bytes] = await Promise.all([
    fetch(base + "layout.json", { cache: "no-store" }).then((r) => r.json()),
    fetch(base + "bloodsport.wasm", { cache: "no-store" }).then((r) => r.arrayBuffer()),
  ]);
  // The engine imports nothing; any import request would be a bug, so fail loudly.
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const e = instance.exports;
  if (e.__wasm_call_ctors) e.__wasm_call_ctors();
  const G = layout.structs.Game;
  const F = layout.structs.Fighter.fields;
  const B = layout.structs.Boxes;
  const size = e.bs_state_size();
  if (size !== G.size) throw new Error(`state size mismatch: wasm ${size}, layout ${G.size}`);
  const ptr = e.blood_alloc(size, 16) >>> 0;
  const boxPtr = e.blood_alloc(B.size, 16) >>> 0;
  if (!ptr || !boxPtr) throw new Error("blood_alloc failed");

  const view = () => new DataView(e.memory.buffer);
  const game = (name) => view().getInt32(ptr + G.fields[name], true);
  const fighter = (which, name) => view().getInt32(ptr + G.fields[which] + F[name], true);

  const api = {
    layout,
    C: layout.consts,
    exports: e,
    init(mode, seed) { e.bs_init(ptr, mode, seed >>> 0); },
    options(mode, aiLevel, c1, c2) { e.bs_set_options(ptr, mode, aiLevel, c1, c2); },
    restart() { e.bs_restart(ptr); },
    step(in1, in2) { e.bs_step(ptr, in1 >>> 0, in2 >>> 0); },
    checksum() { return e.bs_checksum(ptr) >>> 0; },
    game,
    fighter,
    /** A plain-object snapshot of the state for the renderer (one read per field per frame). */
    snapshot() {
      const dv = view();
      const s = {};
      for (const [k, off] of Object.entries(G.fields)) {
        if (k === "p1" || k === "p2") continue;
        s[k] = dv.getInt32(ptr + off, true);
      }
      for (const who of ["p1", "p2"]) {
        const o = {};
        for (const [k, off] of Object.entries(F)) o[k] = dv.getInt32(ptr + G.fields[who] + off, true);
        s[who] = o;
      }
      return s;
    },
    boxes() {
      e.bs_boxes(ptr, boxPtr);
      const dv = view();
      const o = {};
      for (const [k, off] of Object.entries(B.fields)) o[k] = dv.getInt32(boxPtr + off, true);
      return o;
    },
    /** Re-runs the native golden replay inside WebAssembly; true when the checksums match. */
    verifyDeterminism() {
      const g = layout.golden;
      if (!g) return { ok: null };
      const t0 = performance.now();
      const two = e.bs_replay_checksum(g.seed, g.frames, 0) >>> 0;
      const ai = e.bs_replay_checksum(g.seed, g.frames, 1) >>> 0;
      const ms = performance.now() - t0;
      return { ok: two === g.two_player && ai === g.vs_ai, two, ai, want: [g.two_player, g.vs_ai], frames: g.frames * 2, ms };
    },
  };
  return api;
}
