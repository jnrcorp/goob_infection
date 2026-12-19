// Player settings, remembered in the browser between visits.
import { QUALITY_CHOICES } from '../render/quality.js';

// Listed in the order the title-screen button cycles through them.
export const DIFFICULTIES = {
  easy: {
    label: 'Easy',
    description: "Goob spreads very slowly. Infected coworkers follow you around, but never attack. The HUD shows what's left on each floor.",
    infectedOpenDoors: false,
    infectedAttack: false,
    floorBreakdown: true, // HUD shows where the goob / infected are, by floor
    reinfect: false,      // infected re-infect cured coworkers they touch (during the cure)
    lockdownSeconds: 300, // the escape at the end: time to get out before the building seals
    goobSpread: 0.25,     // how fast goob grows and spreads (1 = full speed)
    goobSeep: 0,          // seconds between goob seeping through the vents from the worst floor to the next (0: never)
    // What Marcy does beyond following you and shoving (see story/sidekick.js):
    // banter (reacts to what you do), talk (options when you talk to her),
    // warn (calls out infected behind you, every warnEvery seconds at most),
    // doors (holds the elevator for you), bins (takes a bin to the freezer).
    marcy: { banter: true, talk: true, warn: true, warnEvery: 5, doors: true, bins: true },
  },
  normal: {
    label: 'Normal',
    description: "Goob spreads slowly, and a floor left full of it seeps into the next one. Infected coworkers attack, but can't open doors. The HUD shows what's left on each floor.",
    infectedOpenDoors: false,
    infectedAttack: true,
    floorBreakdown: true,
    reinfect: false,
    lockdownSeconds: 210,
    goobSpread: 0.6,
    goobSeep: 75,
    marcy: { banter: true, talk: true, warn: true, warnEvery: 14, doors: false, bins: false },
  },
  hard: {
    label: 'Hard',
    description: "Goob spreads fast, and seeps through the vents from floor to floor. Infected coworkers attack, shove doors open and re-infect people you've cured, and the HUD won't tell you where anything is.",
    infectedOpenDoors: true,
    infectedAttack: true,
    floorBreakdown: false,
    reinfect: true,
    lockdownSeconds: 150,
    goobSpread: 1,
    goobSeep: 40,
    marcy: { banter: false, talk: false, warn: false, warnEvery: 0, doors: false, bins: false },
  },
};

const KEY = 'goob-infection.settings';

export const settings = load();

export const VOLUMES = [0, 0.25, 0.5, 0.75, 1];

function load() {
  // volume: master; music (elevator music, news) and effects (everything
  // else) mix under it. look: mouse / touch look sensitivity (1 = normal).
  // fov: the camera's vertical field of view, in degrees. touch: on-screen
  // controls ('auto': on touch screens). timer: the speedrun timer.
  const defaults = {
    difficulty: 'normal', volume: 0.75, music: 1, effects: 1, quality: 'auto',
    look: 1, invertY: false, fov: 70, touch: 'auto', timer: false,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    const merged = { ...defaults, ...saved };
    if (!DIFFICULTIES[merged.difficulty]) merged.difficulty = defaults.difficulty;
    if (!QUALITY_CHOICES.includes(merged.quality)) merged.quality = defaults.quality;
    merged.look = clampNumber(merged.look, 0.3, 3, 1);
    merged.fov = clampNumber(merged.fov, 55, 100, 70);
    merged.music = clampNumber(merged.music, 0, 1, 1);
    merged.effects = clampNumber(merged.effects, 0, 1, 1);
    merged.volume = clampNumber(merged.volume, 0, 1, 0.75);
    merged.invertY = !!merged.invertY;
    merged.timer = !!merged.timer;
    if (!['auto', 'on', 'off'].includes(merged.touch)) merged.touch = 'auto';
    return merged;
  } catch {
    return defaults;
  }
}

function clampNumber(v, lo, hi, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
}

// How far the view turns per pixel of mouse (or finger) movement.
export function lookScale() {
  return 0.0022 * settings.look;
}

export function saveSettings() {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Storage can be unavailable (private windows, blocked site data); the
    // setting still applies for this visit.
  }
}

export function difficulty() {
  return DIFFICULTIES[settings.difficulty];
}
