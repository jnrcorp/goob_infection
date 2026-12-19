// All game audio, synthesized with WebAudio (no sound files).
// Loops (hum, vacuum, spray, breathing) are faded in and out each frame by
// setLoops(); one-shots are played with sfx.name(position?).
// Sounds with a position are quieter and panned by distance and direction
// from the listener.

let ctx = null;
let master = null;
// Under master: elevator music on one bus, every other sound on the other.
let musicBus = null;
let effectsBus = null;
const levels = { music: 1, effects: 1 };
let noiseBuffer = null;
// One-shots go through fxBus: dry to the mix, and through a reverb (wet)
// whose level follows the room you're in (setReverb).
let fxBus = null;
let wet = null;
const loops = {};
const listener = { x: 0, y: 0, z: 0, yaw: 0 };
let volume = 0.7;

// Browsers only allow audio after a click or key press, so this is called
// from the title screen buttons.
export function startAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return;
  }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  } catch {
    return; // no audio support
  }
  master = ctx.createGain();
  master.gain.value = volume;
  master.connect(ctx.destination);
  musicBus = ctx.createGain();
  musicBus.gain.value = levels.music;
  musicBus.connect(master);
  effectsBus = ctx.createGain();
  effectsBus.gain.value = levels.effects;
  effectsBus.connect(master);
  noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  let brown = 0;
  for (let i = 0; i < data.length; i++) {
    // Mostly white noise with a little low rumble mixed in.
    brown = (brown + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    data[i] = (Math.random() * 2 - 1) * 0.7 + brown * 3;
  }
  fxBus = ctx.createGain();
  fxBus.connect(effectsBus);
  const reverb = ctx.createConvolver();
  reverb.buffer = impulse(2.4);
  wet = ctx.createGain();
  wet.gain.value = 0;
  fxBus.connect(reverb).connect(wet).connect(effectsBus);
  buildLoops();
}

// A made-up room echo: stereo noise dying away over `seconds`.
function impulse(seconds) {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3.2;
  }
  return buf;
}

// How echoey it is where you are: 0 (carpet, outdoors) to about 0.6 (a
// concrete stairwell). Call every frame; it fades.
export function setReverb(amount) {
  if (!wet) return;
  wet.gain.setTargetAtTime(amount, ctx.currentTime, 0.4);
}

export function setVolume(v) {
  volume = v;
  if (master) master.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
}

// The music and effects levels (0 to 1), under the master volume.
export function setMix(music, effects) {
  levels.music = music;
  levels.effects = effects;
  if (!ctx) return;
  musicBus.gain.setTargetAtTime(music, ctx.currentTime, 0.05);
  effectsBus.gain.setTargetAtTime(effects, ctx.currentTime, 0.05);
}

// Pause the whole mix (menus).
export function setMuted(muted) {
  if (!ctx) return;
  if (muted && ctx.state === 'running') ctx.suspend();
  if (!muted && ctx.state === 'suspended') ctx.resume();
}

export function setListener(x, y, z, yaw) {
  Object.assign(listener, { x, y, z, yaw });
}

// ---------- Building blocks ----------

function noiseSource() {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  src.loop = true;
  return src;
}

function filter(type, frequency, q = 1) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = frequency;
  f.Q.value = q;
  return f;
}

// Output node for a sound: plain, or quieter and panned by position.
function output(pos, gain = 1, range = 18) {
  const g = ctx.createGain();
  if (!pos) {
    g.gain.value = gain;
    g.connect(fxBus);
    return g;
  }
  const dx = pos.x - listener.x;
  const dz = pos.z - listener.z;
  const dy = (pos.y ?? listener.y) - listener.y;
  const dist = Math.hypot(dx, dz, dy * 1.5); // other floors sound further away
  if (dist > range) return null;
  g.gain.value = gain * Math.min(1, 1.5 / (1 + dist * 0.35)) * (1 - dist / range);
  const panner = ctx.createStereoPanner();
  // Listener faces -z at yaw 0; right is +x.
  const right = dx * Math.cos(listener.yaw) - dz * Math.sin(listener.yaw);
  panner.pan.value = Math.max(-0.9, Math.min(0.9, right / Math.max(dist, 1)));
  g.connect(panner).connect(fxBus);
  return g;
}

// Envelope: attack to peak, then decay to silence.
function envelope(param, peak, attack, decay, at = ctx.currentTime) {
  param.setValueAtTime(0.0001, at);
  param.exponentialRampToValueAtTime(peak, at + attack);
  param.exponentialRampToValueAtTime(0.0001, at + attack + decay);
}

function tone({ type = 'sine', freq, to = null, dur, gain = 0.2, attack = 0.005, pos = null, delay = 0, range }) {
  if (!ctx) return;
  const out = output(pos, 1, range);
  if (!out) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ctx.createGain();
  envelope(g.gain, gain, attack, dur, t);
  osc.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + attack + dur + 0.05);
}

function burst({ type = 'bandpass', freq, to = null, q = 1, dur, gain = 0.3, attack = 0.005, pos = null, delay = 0, range }) {
  if (!ctx) return;
  const out = output(pos, 1, range);
  if (!out) return;
  const t = ctx.currentTime + delay;
  const src = noiseSource();
  const f = filter(type, freq, q);
  if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ctx.createGain();
  envelope(g.gain, gain, attack, dur, t);
  src.connect(f).connect(g).connect(out);
  src.start(t, Math.random());
  src.stop(t + attack + dur + 0.05);
}

// ---------- Loops ----------

function loop(name, build) {
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(effectsBus);
  build(gain);
  loops[name] = gain;
}

function buildLoops() {
  // Office: fluorescent 60 Hz hum and a soft air-handling rumble.
  loop('hum', (out) => {
    const osc = ctx.createOscillator();
    osc.frequency.value = 60;
    const og = ctx.createGain();
    og.gain.value = 0.25;
    osc.connect(og).connect(out);
    osc.start();
    const air = noiseSource();
    air.connect(filter('lowpass', 260)).connect(out);
    air.start();
  });
  // Vacuum: whining motor plus rushing air. With goob going in (setVacuum)
  // the air muffles, the motor strains higher and the hose gurgles.
  loop('vacuum', (out) => {
    const motor = ctx.createOscillator();
    motor.type = 'sawtooth';
    motor.frequency.value = 90;
    vac.motor = motor;
    const wobble = ctx.createOscillator();
    wobble.frequency.value = 7;
    const wg = ctx.createGain();
    wg.gain.value = 6;
    wobble.connect(wg).connect(motor.frequency);
    const mg = ctx.createGain();
    mg.gain.value = 0.12;
    motor.connect(filter('lowpass', 1400)).connect(mg).connect(out);
    motor.start();
    wobble.start();
    // A second, higher whine a fifth up, for the turbine.
    const whine = ctx.createOscillator();
    whine.type = 'triangle';
    whine.frequency.value = 135;
    vac.whine = whine;
    const whg = ctx.createGain();
    whg.gain.value = 0.05;
    whine.connect(whg).connect(out);
    whine.start();
    const air = noiseSource();
    vac.air = filter('bandpass', 1800, 0.7);
    air.connect(vac.air).connect(out);
    air.start();
    // The gurgle: low noise chopped up by a fast, wobbling tremolo.
    const gurgle = noiseSource();
    vac.gurgle = ctx.createGain();
    vac.gurgle.gain.value = 0;
    const chop = ctx.createGain();
    chop.gain.value = 0.5;
    const lfo = ctx.createOscillator();
    lfo.type = 'square';
    lfo.frequency.value = 11;
    vac.chop = lfo;
    const depth = ctx.createGain();
    depth.gain.value = 0.5;
    lfo.connect(depth).connect(chop.gain);
    gurgle.connect(filter('bandpass', 420, 2.5)).connect(chop).connect(vac.gurgle).connect(out);
    gurgle.start();
    lfo.start();
  });
  // Wind outdoors: noise swelling and easing in slow gusts.
  loop('wind', (out) => {
    const air = noiseSource();
    const gust = ctx.createGain();
    gust.gain.value = 0.6;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const depth = ctx.createGain();
    depth.gain.value = 0.4;
    lfo.connect(depth).connect(gust.gain);
    const f = filter('lowpass', 520, 0.8);
    const sweep = ctx.createOscillator();
    sweep.frequency.value = 0.13;
    const sweepDepth = ctx.createGain();
    sweepDepth.gain.value = 260;
    sweep.connect(sweepDepth).connect(f.frequency);
    air.connect(f).connect(gust).connect(out);
    air.start();
    lfo.start();
    sweep.start();
  });
  // Car engine: a low growl whose pitch follows the revs (see setEngine).
  loop('engine', (out) => {
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 38;
    const sub = ctx.createOscillator();
    sub.type = 'square';
    sub.frequency.value = 19;
    engineSub = sub;
    const eg = ctx.createGain();
    eg.gain.value = 0.5;
    const sg = ctx.createGain();
    sg.gain.value = 0.25;
    engineOsc.connect(filter('lowpass', 420, 2)).connect(eg).connect(out);
    sub.connect(filter('lowpass', 160)).connect(sg).connect(out);
    engineOsc.start();
    sub.start();
  });
  // Antidote spray: steady hiss.
  loop('spray', (out) => {
    const hiss = noiseSource();
    hiss.connect(filter('highpass', 3500)).connect(out);
    hiss.start();
  });
  // Breathing inside the suit: slow in-and-out swells of muffled noise.
  loop('breath', (out) => {
    const air = noiseSource();
    const swell = ctx.createGain();
    swell.gain.value = 0;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.28; // about one breath every 3.5 s
    const depth = ctx.createGain();
    depth.gain.value = 0.5;
    lfo.connect(depth).connect(swell.gain);
    air.connect(filter('bandpass', 700, 1.4)).connect(swell).connect(out);
    air.start();
    lfo.start();
  });
}

// Fade each loop toward a target level (0 = off).
export function setLoops({ hum = 0, vacuum = 0, spray = 0, breath = 0, engine = 0, wind = 0 }) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const set = (name, v) => loops[name]?.gain.setTargetAtTime(v, t, 0.08);
  loops.wind?.gain.setTargetAtTime(wind * 0.09, t, 0.6);
  set('engine', engine * 0.22);
  set('hum', hum * 0.05);
  set('vacuum', vacuum * 0.35);
  set('spray', spray * 0.12);
  set('breath', breath * 0.1);
}

// ---------- Running water ----------
// A tap left on: a steady splashing hiss from where it is, until stopped.
// Returns { update(), stop() }: update() re-aims it as you move (call each
// frame), or null if there's no audio.
export function startWater(pos) {
  if (!ctx) return null;
  const hiss = noiseSource();
  const splash = noiseSource();
  const g = ctx.createGain();
  g.gain.value = 0;
  const pan = ctx.createStereoPanner();
  hiss.connect(filter('bandpass', 2600, 0.5)).connect(g);
  const sg = ctx.createGain();
  sg.gain.value = 0.6;
  splash.connect(filter('bandpass', 700, 0.9)).connect(sg).connect(g);
  g.connect(pan).connect(effectsBus);
  hiss.start(0, Math.random());
  splash.start(0, Math.random());
  const range = 14;
  const handle = {
    update() {
      const dx = pos.x - listener.x;
      const dz = pos.z - listener.z;
      const dist = Math.hypot(dx, dz, (pos.y - listener.y) * 1.5);
      const level = dist > range ? 0 : 0.1 * Math.min(1, 1.5 / (1 + dist * 0.35)) * (1 - dist / range);
      const t = ctx.currentTime;
      g.gain.setTargetAtTime(level, t, 0.12);
      const right = dx * Math.cos(listener.yaw) - dz * Math.sin(listener.yaw);
      pan.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, right / Math.max(dist, 1))), t, 0.1);
    },
    stop() {
      const t = ctx.currentTime;
      g.gain.setTargetAtTime(0, t, 0.08);
      hiss.stop(t + 0.5);
      splash.stop(t + 0.5);
    },
  };
  handle.update();
  return handle;
}

// ---------- Elevator music ----------
// A generic lounge loop, as heard from a little speaker in the ceiling: a
// bossa bass, soft electric-piano chords and a vibraphone tune over ii-V-I-vi,
// eight bars round and round. Notes are scheduled a moment ahead while it's
// audible; setMusic fades it in and out (stepping in and out of the car).

const MUZAK_BPM = 104;
const midi = (n) => 440 * 2 ** ((n - 69) / 12);
// Per bar: [bass root, bass fifth, chord tones].
const MUZAK_CHORDS = [
  [50, 57, [62, 65, 69, 72]], // Dm7
  [43, 50, [59, 62, 65, 69]], // G9-ish
  [48, 55, [64, 67, 71, 74]], // Cmaj9
  [45, 52, [60, 64, 67, 71]], // Am9
];
// The tune: per bar, [eighth-note step, note, length in eighths]. Eight bars.
const MUZAK_TUNE = [
  [[0, 69, 2], [2, 72, 2], [4, 74, 3], [7, 72, 1]],
  [[0, 71, 2], [2, 74, 2], [4, 77, 2], [6, 76, 2]],
  [[0, 76, 3], [3, 74, 1], [4, 72, 2], [6, 71, 2]],
  [[0, 72, 2], [2, 69, 2], [4, 67, 4]],
  [[0, 77, 2], [2, 76, 2], [4, 74, 2], [6, 69, 2]],
  [[0, 67, 2], [2, 71, 2], [4, 74, 2], [6, 77, 2]],
  [[0, 76, 2], [2, 79, 2], [4, 76, 2], [6, 72, 2]],
  [[0, 69, 4], [5, 67, 1], [6, 64, 2]],
];
let muzak = null;

function buildMuzak() {
  const bus = ctx.createGain();
  bus.gain.value = 0;
  // A small, tinny ceiling speaker.
  bus.connect(filter('highpass', 220)).connect(filter('lowpass', 2800)).connect(musicBus);
  muzak = { bus, next: 0, step: 0, level: 0 };
}

function muzakNote(t, note, dur, { type = 'sine', gain = 0.2, attack = 0.01, overtone = 0, tremolo = 0 }) {
  const out = ctx.createGain();
  out.connect(muzak.bus);
  const g = ctx.createGain();
  envelope(g.gain, gain, attack, dur, t);
  g.connect(out);
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.value = midi(note);
  osc.connect(g);
  osc.start(t);
  osc.stop(t + attack + dur + 0.05);
  if (overtone) {
    // A quieter octave above, for an electric-piano shimmer.
    const o2 = ctx.createOscillator();
    o2.frequency.value = midi(note + 12);
    const g2 = ctx.createGain();
    g2.gain.value = overtone;
    o2.connect(g2).connect(g);
    o2.start(t);
    o2.stop(t + attack + dur + 0.05);
  }
  if (tremolo) {
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.5;
    const depth = ctx.createGain();
    depth.gain.value = tremolo;
    lfo.connect(depth).connect(out.gain);
    lfo.start(t);
    lfo.stop(t + attack + dur + 0.05);
  }
}

// One eighth note of the loop.
function muzakStep(step, t, eighth) {
  const bar = Math.floor(step / 8);
  const beat = step % 8;
  const [root, fifth, chord] = MUZAK_CHORDS[bar % MUZAK_CHORDS.length];
  // Bossa bass: root on 1, fifth on the and of 2, root on 3, fifth on the and of 4.
  const bass = { 0: root, 3: fifth, 4: root, 7: fifth }[beat];
  if (bass) muzakNote(t, bass, eighth * 1.6, { type: 'triangle', gain: 0.28, attack: 0.01 });
  // Chords: soft, pushed stabs.
  if (beat === 0 || beat === 3 || beat === 6) {
    for (const n of chord) muzakNote(t, n, eighth * (beat === 0 ? 2.4 : 1.4), { gain: 0.045, attack: 0.015, overtone: 0.25 });
  }
  // Brushes: a soft shaker on the off-beats.
  if (beat % 2 === 1) {
    const src = noiseSource();
    const g = ctx.createGain();
    envelope(g.gain, 0.03, 0.005, 0.07, t);
    src.connect(filter('highpass', 5000)).connect(g).connect(muzak.bus);
    src.start(t, Math.random());
    src.stop(t + 0.1);
  }
  // The vibraphone tune.
  for (const [at, note, len] of MUZAK_TUNE[bar % MUZAK_TUNE.length]) {
    if (at === beat) muzakNote(t, note, eighth * len * 1.2, { gain: 0.12, attack: 0.008, tremolo: 0.35 });
  }
}

// level: 0 (silent) to 1 (standing in the car). Call every frame.
export function setMusic(level) {
  if (!ctx) return;
  if (!muzak) buildMuzak();
  const t = ctx.currentTime;
  muzak.bus.gain.setTargetAtTime(level * 0.5, t, 0.45);
  // Keep notes coming while it's audible (and through its fade-out).
  if (level > 0.001) muzak.level = 2;
  else muzak.level = Math.max(0, muzak.level - 1 / 60);
  if (muzak.level <= 0) return;
  const eighth = 60 / MUZAK_BPM / 2;
  if (muzak.next < t) muzak.next = t + 0.05;
  while (muzak.next < t + 0.3) {
    muzakStep(muzak.step, muzak.next, eighth);
    muzak.next += eighth;
    muzak.step = (muzak.step + 1) % (8 * MUZAK_TUNE.length);
  }
}

// The vacuum's motor: on (spinning up or down), load 0 to 1 (how much goob
// is going in right now) and fill 0 to 1 (the tank).
const vac = {};
export function setVacuum({ on, load = 0, fill = 0 }) {
  if (!vac.motor) return;
  const t = ctx.currentTime;
  const pitch = on ? 180 + load * 45 + fill * 20 : 70;
  vac.motor.frequency.setTargetAtTime(pitch, t, on ? 0.12 : 0.25);
  vac.whine.frequency.setTargetAtTime(pitch * 1.5 * (1 + load * 0.06), t, on ? 0.15 : 0.25);
  vac.air.frequency.setTargetAtTime(1800 - load * 900, t, 0.1);
  vac.gurgle.gain.setTargetAtTime(on ? load * 0.9 : 0, t, 0.08);
  vac.chop.frequency.setTargetAtTime(9 + Math.random() * 6, t, 0.2);
}

// Engine pitch: revs 0 (idle) to 1 (flat out).
let engineOsc = null;
let engineSub = null;
export function setEngine(revs) {
  if (!engineOsc) return;
  const t = ctx.currentTime;
  engineOsc.frequency.setTargetAtTime(38 + revs * 95, t, 0.1);
  engineSub.frequency.setTargetAtTime(19 + revs * 47, t, 0.1);
}

// ---------- One-shots ----------

export const sfx = {
  ui: () => tone({ type: 'square', freq: 880, to: 1320, dur: 0.06, gain: 0.05 }),
  // Footsteps sound like what you're walking on (a room's floor material).
  step: (pos, surface = 'concrete') => {
    const pitch = 0.9 + Math.random() * 0.2;
    if (surface === 'carpet' || surface === 'carpetRed') {
      burst({ type: 'lowpass', freq: 320 * pitch, dur: 0.06, gain: 0.05, pos, range: 8 });
    } else if (surface === 'tile' || surface === 'linoleum') {
      burst({ type: 'lowpass', freq: 450 * pitch, dur: 0.05, gain: 0.06, pos, range: 10 });
      burst({ type: 'bandpass', freq: 2600 * pitch, q: 1.6, dur: 0.025, gain: 0.05, pos, range: 10 });
    } else if (surface === 'freezerFloor') {
      // Steel plate: a dull clank.
      burst({ type: 'lowpass', freq: 500 * pitch, dur: 0.06, gain: 0.06, pos, range: 10 });
      tone({ type: 'triangle', freq: 420 * pitch, to: 380 * pitch, dur: 0.09, gain: 0.025, pos, range: 10 });
    } else {
      // Concrete, asphalt: gritty.
      burst({ type: 'lowpass', freq: 520 * pitch, dur: 0.07, gain: 0.065, pos, range: 10 });
      burst({ type: 'bandpass', freq: 1500 * pitch, q: 0.7, dur: 0.04, gain: 0.03, pos, range: 10 });
    }
  },
  // The tank's full: a long gurgling slurp.
  slurp: () => {
    burst({ type: 'bandpass', freq: 300, to: 1300, q: 3, dur: 0.55, gain: 0.22, attack: 0.03 });
    [0, 0.12, 0.22, 0.34].forEach((d, i) => tone({ type: 'sine', freq: 260 + i * 70, to: 520 + i * 90, dur: 0.07, gain: 0.08, delay: d }));
  },
  door: (pos) => {
    tone({ type: 'sawtooth', freq: 140, to: 95, dur: 0.35, gain: 0.04, attack: 0.05, pos });
    burst({ type: 'lowpass', freq: 300, dur: 0.12, gain: 0.12, pos, delay: 0.3 });
  },
  pickup: () => {
    tone({ freq: 660, dur: 0.1, gain: 0.08 });
    tone({ freq: 990, dur: 0.15, gain: 0.08, delay: 0.08 });
  },
  // A blob of goob gone: a wet slap, a sucking pop and a few bubbles.
  squelch: (pos) => {
    tone({ freq: 320, to: 90, dur: 0.18, gain: 0.12, pos, range: 12 });
    burst({ freq: 900, to: 300, q: 2, dur: 0.15, gain: 0.12, pos, range: 12 });
    burst({ type: 'lowpass', freq: 380, to: 140, q: 3, dur: 0.22, gain: 0.14, pos, range: 12, delay: 0.03 });
    for (let i = 0; i < 3; i++) sfx.bubble(pos, 0.08 + i * 0.07 + Math.random() * 0.05, 1.2);
  },
  // One bubble popping in goob: a quick rising blip.
  bubble: (pos, delay = 0, loud = 1) => {
    const f = 260 + Math.random() * 380;
    tone({ type: 'sine', freq: f, to: f * (2.2 + Math.random()), dur: 0.05 + Math.random() * 0.04, gain: 0.05 * loud, attack: 0.003, pos, range: 9, delay });
  },
  blast: () => {
    burst({ type: 'lowpass', freq: 2500, to: 200, dur: 0.45, gain: 0.45, attack: 0.01 });
    tone({ type: 'sine', freq: 90, to: 40, dur: 0.3, gain: 0.25 });
  },
  hurt: () => {
    tone({ type: 'square', freq: 110, to: 55, dur: 0.25, gain: 0.15 });
    burst({ type: 'lowpass', freq: 800, dur: 0.2, gain: 0.3 });
  },
  // An infected coworker: a throaty groan through vowel-like formants that
  // slide ("uhh" toward "aww"), with goob gurgling in the throat. Angrier
  // (chasing) ones are louder, shorter and rise at the end.
  moan: (pos, pitch = 1, angry = false) => {
    if (!ctx) return;
    const out = output(pos, angry ? 1.1 : 0.85, 22);
    if (!out) return;
    const t = ctx.currentTime;
    const dur = angry ? 0.7 + Math.random() * 0.5 : 1.2 + Math.random() * 0.9;
    const base = (95 + Math.random() * 40) * pitch;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(base, t);
    if (angry) {
      osc.frequency.linearRampToValueAtTime(base * 0.9, t + dur * 0.5);
      osc.frequency.linearRampToValueAtTime(base * 1.35, t + dur);
    } else {
      osc.frequency.linearRampToValueAtTime(base * 0.78, t + dur);
    }
    const vib = ctx.createOscillator();
    vib.frequency.value = 5 + Math.random() * 2;
    const vg = ctx.createGain();
    vg.gain.value = base * 0.05;
    vib.connect(vg).connect(osc.frequency);
    const g = ctx.createGain();
    envelope(g.gain, angry ? 0.2 : 0.14, angry ? 0.08 : 0.25, dur, t);
    // Two formants gliding between vowels.
    const [a1, a2, b1, b2] = Math.random() < 0.5 ? [600, 1000, 750, 1150] : [450, 800, 700, 1100];
    for (const [from, to, q, level] of [[a1, b1, 6, 1], [a2, b2, 8, 0.55]]) {
      const f = filter('bandpass', from, q);
      f.frequency.setValueAtTime(from, t);
      f.frequency.linearRampToValueAtTime(to, t + dur * 0.7);
      const fg = ctx.createGain();
      fg.gain.value = level * 2.2;
      osc.connect(f).connect(fg).connect(g);
    }
    osc.connect(filter('lowpass', 300)).connect(g);
    g.connect(out);
    // The gurgle: noise chopped at a wobbly rate.
    const gurgle = noiseSource();
    const gg = ctx.createGain();
    envelope(gg.gain, angry ? 0.09 : 0.06, 0.2, dur * 0.9, t);
    const chop = ctx.createGain();
    chop.gain.value = 0.5;
    const lfo = ctx.createOscillator();
    lfo.type = 'square';
    lfo.frequency.value = 13 + Math.random() * 8;
    const depth = ctx.createGain();
    depth.gain.value = 0.5;
    lfo.connect(depth).connect(chop.gain);
    gurgle.connect(filter('bandpass', 350, 3)).connect(chop).connect(gg).connect(out);
    osc.start(t);
    vib.start(t);
    lfo.start(t);
    gurgle.start(t, Math.random());
    const end = t + dur + 0.4;
    for (const n of [osc, vib, lfo, gurgle]) n.stop(end);
  },
  // Marcy shoving an infected coworker away (a thump and a scuffle).
  shove: (pos) => {
    tone({ type: 'sine', freq: 130, to: 60, dur: 0.16, gain: 0.22, pos, range: 16 });
    burst({ type: 'lowpass', freq: 900, to: 250, dur: 0.22, gain: 0.28, pos, range: 16 });
  },
  lunge: (pos) => burst({ freq: 400, to: 150, q: 3, dur: 0.3, gain: 0.25, pos }),
  bin: (pos) => {
    tone({ type: 'triangle', freq: 180, to: 120, dur: 0.25, gain: 0.2, pos });
    burst({ type: 'lowpass', freq: 600, dur: 0.15, gain: 0.25, pos });
  },
  pour: () => burst({ freq: 500, to: 150, q: 1.5, dur: 0.9, gain: 0.25, attack: 0.1 }),
  elevator: (pos) => {
    tone({ freq: 1046, dur: 0.5, gain: 0.12, pos });
    tone({ freq: 784, dur: 0.7, gain: 0.12, pos, delay: 0.25 });
  },
  cure: (pos) => {
    [523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, dur: 0.3, gain: 0.1, delay: i * 0.07, pos }));
  },
  smash: () => {
    burst({ type: 'highpass', freq: 3000, dur: 0.6, gain: 0.5 });
    burst({ type: 'lowpass', freq: 600, to: 120, dur: 0.8, gain: 0.5 });
    tone({ freq: 220, to: 60, dur: 0.5, gain: 0.3 });
  },
  lock: () => {
    tone({ type: 'square', freq: 200, dur: 0.05, gain: 0.12 });
    tone({ type: 'square', freq: 140, dur: 0.12, gain: 0.15, delay: 0.1 });
    burst({ type: 'lowpass', freq: 400, dur: 0.3, gain: 0.35, delay: 0.1 });
  },
  breach: () => {
    burst({ freq: 700, to: 200, q: 1, dur: 1.4, gain: 0.4, attack: 0.05 });
    tone({ type: 'sawtooth', freq: 300, to: 60, dur: 1.4, gain: 0.12 });
  },
  // Morning at home.
  alarm: (pos) => {
    for (let i = 0; i < 4; i++) tone({ type: 'square', freq: 1760, dur: 0.07, gain: 0.07, delay: i * 0.12, pos, range: 30 });
  },
  water: () => burst({ type: 'bandpass', freq: 2400, q: 0.6, dur: 1.4, gain: 0.18, attack: 0.15 }),
  // Automatic doors: a soft chime of the sensor (opening only), then the
  // motor's whir rising (opening) or falling (closing), and a rubbery bump
  // as they meet or stop.
  autoDoor: (pos, opening) => {
    if (opening) tone({ freq: 1320, dur: 0.12, gain: 0.03, pos, range: 20 });
    tone({ type: 'sawtooth', freq: opening ? 85 : 120, to: opening ? 125 : 80, dur: 0.75, gain: 0.05, attack: 0.08, pos, range: 20, delay: 0.03 });
    burst({ type: 'bandpass', freq: opening ? 900 : 1300, to: opening ? 1500 : 700, q: 1.2, dur: 0.7, gain: 0.07, attack: 0.1, pos, range: 20 });
    burst({ type: 'lowpass', freq: 220, q: 1, dur: 0.12, gain: 0.12, pos, range: 20, delay: 0.72 });
  },
  // A toilet flush: the handle, a rush of water swirling down (falling in
  // pitch), a couple of gurgles, then the tank hissing as it refills.
  flush: (pos) => {
    tone({ type: 'square', freq: 1400, to: 700, dur: 0.03, gain: 0.05, pos, range: 25 });
    burst({ type: 'bandpass', freq: 1100, to: 320, q: 0.8, dur: 2.6, gain: 0.32, attack: 0.12, pos, range: 25, delay: 0.08 });
    burst({ type: 'lowpass', freq: 500, to: 160, q: 1.2, dur: 2.2, gain: 0.22, attack: 0.3, pos, range: 25, delay: 0.3 });
    for (const [delay, freq] of [[1.5, 210], [1.85, 170], [2.25, 140]]) {
      tone({ type: 'sine', freq, to: freq * 0.5, dur: 0.22, gain: 0.07, pos, range: 25, delay });
    }
    burst({ type: 'bandpass', freq: 3200, q: 0.7, dur: 3.2, gain: 0.05, attack: 0.6, pos, range: 25, delay: 2.4 });
  },
  coffee: () => {
    burst({ freq: 700, to: 300, q: 2, dur: 1.2, gain: 0.18, attack: 0.1 });
    tone({ freq: 90, to: 70, dur: 0.8, gain: 0.08, delay: 0.2 });
  },
  ding: () => {
    burst({ type: 'lowpass', freq: 900, dur: 0.08, gain: 0.2 });
    tone({ freq: 2093, dur: 0.6, gain: 0.08, delay: 0.1 });
  },
  rustle: () => burst({ type: 'bandpass', freq: 1400, q: 0.8, dur: 0.7, gain: 0.14, attack: 0.1 }),
  keys: () => [2600, 3100, 2900].forEach((f, i) => tone({ type: 'triangle', freq: f, dur: 0.08, gain: 0.05, delay: i * 0.06 })),
  carDoor: () => {
    burst({ type: 'lowpass', freq: 500, dur: 0.18, gain: 0.35 });
    tone({ type: 'triangle', freq: 110, to: 70, dur: 0.15, gain: 0.15 });
  },
  crash: () => {
    burst({ type: 'lowpass', freq: 900, to: 150, dur: 0.35, gain: 0.45 });
    tone({ type: 'triangle', freq: 90, to: 50, dur: 0.3, gain: 0.25 });
  },
  gate: () => {
    tone({ type: 'sawtooth', freq: 90, to: 70, dur: 0.9, gain: 0.05, attack: 0.1 });
    burst({ type: 'lowpass', freq: 400, dur: 0.25, gain: 0.3, delay: 0.85 });
  },
  // Building lockdown: a two-tone klaxon (repeat it every couple of seconds).
  klaxon: () => {
    tone({ type: 'sawtooth', freq: 520, dur: 0.45, gain: 0.07, attack: 0.03 });
    tone({ type: 'sawtooth', freq: 390, dur: 0.45, gain: 0.07, attack: 0.03, delay: 0.5 });
  },
  // A police siren wailing up and down, from pos (repeat it).
  siren: (pos) => {
    tone({ type: 'triangle', freq: 650, to: 1300, dur: 0.9, gain: 0.08, attack: 0.1, pos, range: 60 });
    tone({ type: 'triangle', freq: 1300, to: 650, dur: 0.9, gain: 0.08, attack: 0.05, pos, range: 60, delay: 1.0 });
  },
  intercom: () => {
    tone({ type: 'square', freq: 1200, dur: 0.08, gain: 0.05 });
    burst({ type: 'bandpass', freq: 2000, q: 4, dur: 0.3, gain: 0.08, delay: 0.1 });
  },
};

// ---------- Ambience ----------
// Now and then, somewhere around you: the building creaking, a pipe
// knocking, a vent gusting, something heavy thudding far off, and (during
// the outbreak) a moan from a room or two away. Outdoors it's birds and the
// odd distant car. Call every frame.
let ambienceIn = 6;
export function updateAmbience(dt, { outside = false, outbreak = false } = {}) {
  if (!ctx) return;
  ambienceIn -= dt;
  if (ambienceIn > 0) return;
  ambienceIn = 5 + Math.random() * 10;
  // Somewhere 8 to 16 m off, in any direction.
  const angle = Math.random() * Math.PI * 2;
  const dist = 8 + Math.random() * 8;
  const pos = { x: listener.x + Math.cos(angle) * dist, y: listener.y, z: listener.z + Math.sin(angle) * dist };
  const range = 30;
  const pick = (options) => options[Math.floor(Math.random() * options.length)];
  if (outside) {
    pick([
      () => [0, 0.14, 0.26].forEach((d) => {
        const f = 2600 + Math.random() * 1400;
        tone({ type: 'sine', freq: f, to: f * 1.3, dur: 0.07, gain: 0.03, pos, range, delay: d });
      }),
      () => burst({ type: 'lowpass', freq: 300, to: 600, q: 0.7, dur: 2.5, gain: 0.08, attack: 1, pos, range }),
    ])();
    return;
  }
  const sounds = [
    // A creak: a slow, resonant groan of the structure.
    () => {
      const f = 140 + Math.random() * 120;
      burst({ type: 'bandpass', freq: f, to: f * 1.4, q: 18, dur: 0.9, gain: 0.12, attack: 0.25, pos, range });
    },
    // A pipe knocking.
    () => [0, 0.17, 0.31].forEach((d) => tone({ type: 'triangle', freq: 300 + Math.random() * 60, to: 240, dur: 0.06, gain: 0.04, pos, range, delay: d })),
    // A vent gusting.
    () => burst({ type: 'bandpass', freq: 600, to: 900, q: 0.8, dur: 2.2, gain: 0.07, attack: 0.9, pos, range }),
    // Something heavy, far off.
    () => {
      tone({ type: 'sine', freq: 60, to: 38, dur: 0.4, gain: 0.08, pos, range });
      burst({ type: 'lowpass', freq: 220, dur: 0.3, gain: 0.12, pos, range });
    },
  ];
  if (outbreak) {
    sounds.push(() => sfx.moan(pos, 0.7 + Math.random() * 0.4));
    sounds.push(() => [0, 0.2, 0.45].forEach((d) => sfx.bubble(pos, d, 1.4)));
  }
  pick(sounds)();
}
