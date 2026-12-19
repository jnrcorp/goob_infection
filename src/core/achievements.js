// Achievements: feats across both chapters, remembered in the browser
// between visits. unlock(id) earns one (once) and tells whoever's listening
// (main.js shows a pop-up); count(stat) keeps running totals for the ones
// that need a few of something.

const KEY = 'goob-infection.achievements';

export const ACHIEVEMENTS = [
  { id: 'firstCure', title: 'First Dose', text: 'Cure your first coworker.' },
  { id: 'hank', title: 'Big Guy', text: 'Cure Hank, who took the whole splash.' },
  { id: 'files1', title: 'Paper Trail', text: 'Find every file in chapter 1.' },
  { id: 'upgrades', title: 'Kitted Out', text: 'Find both hidden vacuum upgrades.' },
  { id: 'fullTank', title: 'Brimming', text: 'Fill the vacuum tank to the top.' },
  { id: 'chapter1', title: 'Contained', text: 'Finish chapter 1.' },
  { id: 'chapter1Hard', title: 'Hazard Pay', text: 'Finish chapter 1 on Hard.' },
  { id: 'noBreach1', title: 'Airtight', text: 'Finish chapter 1 without your suit ever breaching.' },
  { id: 'voss', title: 'Hosed Down', text: 'Cure Guard Voss.' },
  { id: 'badges', title: 'Never Forgotten', text: 'Find all five missing employees’ badges.' },
  { id: 'extras', title: 'Prepared', text: 'Find the quiet boots and the antidote concentrate.' },
  { id: 'ghost', title: 'Ghost', text: 'Get the B3 keycard without being caught.' },
  { id: 'distract', title: 'Look Over There', text: 'Have Marcy distract five guards.', stat: 'distract', goal: 5 },
  { id: 'chapter2', title: 'The True Facility', text: 'Finish chapter 2.' },
  { id: 'chapter2Hard', title: 'Overtime', text: 'Finish chapter 2 on Hard.' },
  { id: 'photo', title: 'Say Goob', text: 'Save a picture in photo mode.' },
];

const state = load();
let listener = null;

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { earned: saved.earned ?? {}, stats: saved.stats ?? {} };
  } catch {
    return { earned: {}, stats: {} };
  }
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage unavailable: they still count for this visit.
  }
}

// Called with the achievement when one is earned.
export function onAchievement(fn) {
  listener = fn;
}

export function earned(id) {
  return !!state.earned[id];
}

export function earnedCount() {
  return ACHIEVEMENTS.filter((a) => state.earned[a.id]).length;
}

// Earn it (if not already). True if it was new.
export function unlock(id) {
  const a = ACHIEVEMENTS.find((x) => x.id === id);
  if (!a || state.earned[id]) return false;
  state.earned[id] = Date.now();
  save();
  listener?.(a);
  return true;
}

// Add to a running total, and earn whatever that total completes.
export function count(stat, n = 1) {
  state.stats[stat] = (state.stats[stat] ?? 0) + n;
  save();
  for (const a of ACHIEVEMENTS) if (a.stat === stat && state.stats[stat] >= a.goal) unlock(a.id);
  return state.stats[stat];
}

export function progress(a) {
  return a.stat ? Math.min(a.goal, state.stats[a.stat] ?? 0) : null;
}
