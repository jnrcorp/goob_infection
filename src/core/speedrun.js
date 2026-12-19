// The speedrun timer: how long this run of a chapter has taken (only while
// playing, not paused or in menus), and the best time for each chapter and
// difficulty. Only a run started from the chapter's beginning, on one
// difficulty the whole way, can set a best time.

import { settings } from './settings.js';

const KEY = 'goob-infection.times';

export const run = { chapter: 1, time: 0, valid: false, difficulty: 'normal' };

export function startRun(chapter, fromStart) {
  Object.assign(run, { chapter, time: 0, valid: fromStart, difficulty: settings.difficulty });
}

// Picking up a saved run (Continue): it keeps its time, but stops counting
// for a best time if the difficulty has changed since.
export function resumeRun(chapter, saved) {
  Object.assign(run, {
    chapter,
    time: saved?.time ?? 0,
    valid: !!saved?.valid && saved.difficulty === settings.difficulty,
    difficulty: settings.difficulty,
  });
}

// What to keep in the autosave.
export function runSnapshot() {
  return { time: run.time, valid: run.valid, difficulty: run.difficulty };
}

export function tickRun(dt) {
  run.time += dt;
}

export function bestTimes() {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

export function bestTime(chapter, difficulty) {
  return bestTimes()[`${chapter}-${difficulty}`] ?? null;
}

// The chapter's done: { time, best, newBest } (best is the record before
// this run; newBest only if this run could set one and did).
export function finishRun() {
  const key = `${run.chapter}-${run.difficulty}`;
  const times = bestTimes();
  const best = times[key] ?? null;
  const newBest = run.valid && (best === null || run.time < best);
  if (newBest) {
    times[key] = run.time;
    try {
      localStorage.setItem(KEY, JSON.stringify(times));
    } catch {
      // Storage unavailable: the time just isn't kept.
    }
  }
  return { time: run.time, best, newBest, valid: run.valid };
}

// 75.25 -> "1:15.2"; an hour or more -> "1:02:03.4".
export function formatTime(seconds) {
  const tenths = Math.floor(seconds * 10);
  const t = Math.floor(tenths / 10);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return `${h ? `${h}:${pad(m)}` : m}:${pad(s)}.${tenths % 10}`;
}
