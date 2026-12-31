// Sound: licensed samples when present (web/assets/licensed/, listed in web/assets/audio.json),
// otherwise synthesized WebAudio effects. Licensed files are git-ignored and never committed.

export function createAudio() {
  let ctx = null;
  const buffers = {}; // cue -> [AudioBuffer]
  const music = {}; // name -> HTMLAudioElement
  let currentMusic = null;
  let pendingMusic = null;
  let manifest = null;
  let loaded = false;

  const ensure = () => {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume();
    if (manifest && !loaded) { loaded = true; loadSamples(); }
    if (pendingMusic) { const m = pendingMusic; pendingMusic = null; playMusic(m); }
    return ctx;
  };
  addEventListener("keydown", ensure);
  addEventListener("pointerdown", ensure);

  fetch("assets/audio.json", { cache: "no-store", signal: AbortSignal.timeout(4000) })
    .then((r) => (r.ok ? r.json() : null))
    .then((m) => { manifest = m; if (m && ctx && !loaded) { loaded = true; loadSamples(); } })
    .catch(() => {});

  async function loadSamples() {
    for (const [name, f] of Object.entries(manifest.music || {})) {
      const r = await fetch("assets/" + f, { method: "HEAD" }).catch(() => null);
      if (!r || !r.ok) continue;
      const a = new Audio("assets/" + f);
      a.loop = true; a.volume = manifest.musicVolume ?? 0.35; a.preload = "auto";
      music[name] = a;
    }
    if (pendingMusic) { const m = pendingMusic; pendingMusic = null; playMusic(m); }
    for (const [cue, files] of Object.entries(manifest.cues || {})) {
      for (const f of files) {
        try {
          const r = await fetch("assets/" + f);
          if (!r.ok) continue;
          const buf = await ctx.decodeAudioData(await r.arrayBuffer());
          (buffers[cue] ||= []).push(buf);
        } catch { /* missing or undecodable: this cue keeps its synthesized fallback */ }
      }
    }
    console.log("[bloodsport] audio samples", JSON.stringify(Object.fromEntries(Object.entries(buffers).map(([k, v]) => [k, v.length]))), "music", Object.keys(music).join(","));
  }

  function sample(cue, gain = 1, rate = 1) {
    const list = buffers[cue];
    if (!ctx || !list || !list.length) return false;
    const src = ctx.createBufferSource();
    src.buffer = list[Math.floor(Math.random() * list.length)];
    src.playbackRate.value = rate * (0.96 + Math.random() * 0.08);
    const g = ctx.createGain(); g.gain.value = gain * (manifest.sfxVolume ?? 0.9);
    src.connect(g).connect(ctx.destination); src.start();
    return true;
  }

  function playMusic(name) {
    const want = music[name] || null;
    if (!want) { pendingMusic = name; if (currentMusic) currentMusic.pause(); currentMusic = null; return; }
    if (currentMusic === want && !want.paused) return;
    if (currentMusic) currentMusic.pause();
    currentMusic = want;
    want.currentTime = 0;
    want.play().catch(() => { pendingMusic = name; });
  }

  function noise(dur, freq, gain, q = 1.2) {
    const c = ctx; if (!c) return;
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.value = gain;
    src.connect(f).connect(g).connect(c.destination); src.start();
  }
  function tone(freq, dur, gain, type = "square", slide = 0.5) {
    const c = ctx; if (!c) return;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(freq, c.currentTime);
    o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), c.currentTime + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + dur);
  }
  return {
    ensure,
    music: playMusic,
    stopMusic() { if (currentMusic) currentMusic.pause(); currentMusic = null; pendingMusic = null; },
    hit(heavy) { if (sample(heavy ? "hit_heavy" : "hit_light") || sample("hit_light", 1, heavy ? 0.85 : 1)) return; noise(heavy ? 0.22 : 0.12, heavy ? 500 : 900, heavy ? 0.9 : 0.6); tone(heavy ? 110 : 160, 0.15, 0.25, "sawtooth", 0.4); },
    block() { if (sample("block")) return; noise(0.08, 2400, 0.35, 4); tone(900, 0.05, 0.08, "square", 0.8); },
    whoosh() { if (sample("whoosh", 0.6)) return; noise(0.09, 1400, 0.12, 0.6); },
    ko() { if (sample("ko")) return; tone(220, 1.1, 0.35, "sawtooth", 0.25); noise(0.6, 300, 0.6); },
    fall() { sample("fall"); },
    announce() { if (sample("fight_call")) return; tone(330, 0.18, 0.18, "square", 1); setTimeout(() => tone(495, 0.3, 0.18, "square", 1), 160); },
    menu() { if (sample("menu", 0.5)) return; tone(660, 0.06, 0.1, "square", 1); },
  };
}
