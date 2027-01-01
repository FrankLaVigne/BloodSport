// Keyboard and gamepad -> the engine's input bits (values come from layout.json consts).

export const KEYMAP = {
  p1: { left: ["KeyA"], right: ["KeyD"], up: ["KeyW"], down: ["KeyS"], punch: ["KeyF"], kick: ["KeyG"], block: ["KeyH"], start: ["Enter", "Space"] },
  p2: {
    left: ["ArrowLeft"], right: ["ArrowRight"], up: ["ArrowUp"], down: ["ArrowDown"],
    punch: ["Comma", "Numpad1", "KeyK"], kick: ["Period", "Numpad2", "KeyL"], block: ["Slash", "Numpad3", "Semicolon"], start: ["NumpadEnter"],
  },
};

export function createInput(C) {
  const down = new Set();
  const BIT = { left: C.IN_LEFT, right: C.IN_RIGHT, up: C.IN_UP, down: C.IN_DOWN, punch: C.IN_PUNCH, kick: C.IN_KICK, block: C.IN_BLOCK, start: C.IN_START };
  const watched = new Set(Object.values(KEYMAP).flatMap((m) => Object.values(m).flat()));
  addEventListener("keydown", (ev) => {
    if (watched.has(ev.code)) ev.preventDefault();
    down.add(ev.code);
  });
  addEventListener("keyup", (ev) => down.delete(ev.code));
  addEventListener("blur", () => down.clear());

  function keyBits(map) {
    let b = 0;
    for (const [action, codes] of Object.entries(map)) if (codes.some((c) => down.has(c))) b |= BIT[action];
    return b;
  }

  // Standard-mapping gamepads: d-pad or left stick to move; A/X punch, B/Y kick, bumpers/triggers block.
  function padBits(pad) {
    if (!pad) return 0;
    const btn = (i) => pad.buttons[i] && (pad.buttons[i].pressed || pad.buttons[i].value > 0.5);
    const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
    let b = 0;
    if (btn(14) || ax < -0.5) b |= BIT.left;
    if (btn(15) || ax > 0.5) b |= BIT.right;
    if (btn(12) || ay < -0.6) b |= BIT.up;
    if (btn(13) || ay > 0.6) b |= BIT.down;
    if (btn(0) || btn(2)) b |= BIT.punch;
    if (btn(1) || btn(3)) b |= BIT.kick;
    if (btn(4) || btn(5) || btn(6) || btn(7)) b |= BIT.block;
    if (btn(9)) b |= BIT.start;
    return b;
  }

  function pads() {
    return (navigator.getGamepads ? [...navigator.getGamepads()] : []).filter((p) => p && p.connected);
  }

  return {
    BIT,
    pads,
    /** Bits for both players this frame. Pad 1 drives player 1, pad 2 drives player 2. */
    sample() {
      const ps = pads();
      return { p1: keyBits(KEYMAP.p1) | padBits(ps[0]), p2: keyBits(KEYMAP.p2) | padBits(ps[1]) };
    },
    isDown: (code) => down.has(code),
    /** True while any key or any gamepad button is held (used to interrupt the attract demo). */
    any: () => down.size > 0 || pads().some((p) => p.buttons.some((b) => b.pressed)),
  };
}
