import * as THREE from 'three';
import { GameRenderer } from './render/renderer.js';
import { setContactShadowStrength } from './render/shadows.js';
import { QUALITY_PRESETS, QUALITY_CHOICES, detectQuality, lowerQuality } from './render/quality.js';
import { createMaterials } from './render/materials.js';
import { CollisionWorld } from './world/collision.js';
import { Interactions } from './world/interaction.js';
import { buildBuilding } from './world/buildBuilding.js';
import { showStaticAround } from './world/staticBuilder.js';
import { createCast, pushAside } from './npc/cast.js';
import { Player } from './player/player.js';
import { Viewmodel } from './player/viewmodel.js';
import { PhotoMode } from './ui/photoMode.js';
import { setBurstScene, updateBursts } from './render/bursts.js';
import { Vacuum } from './player/vacuum.js';
import { Antidote } from './player/antidote.js';
import { GoobGraph } from './goob/goobGraph.js';
import { GoobSystem } from './goob/goobSystem.js';
import { Navigation } from './npc/navigation.js';
import { Spill } from './story/spill.js';
import { Chapter1 } from './story/chapter1.js';
import { Input } from './core/input.js';
import { TouchControls, touchScreen } from './ui/touchControls.js';
import { ACTIONS, RESERVED, bind, resetBindings, keyName, keyOf, keyboardKeyOf, setTouchNames } from './core/bindings.js';
import { DIFFICULTIES, settings, saveSettings, difficulty } from './core/settings.js';
import { startAudio, setVolume, setMix, setMuted, setListener, setLoops, setMusic, setReverb, setVacuum, updateAmbience, sfx } from './core/sound.js';
import { ACHIEVEMENTS, onAchievement, unlock, earned, earnedCount, progress } from './core/achievements.js';
import { saveGame, loadGame, clearSave } from './core/save.js';
import { run, startRun, resumeRun, runSnapshot, tickRun, finishRun, bestTimes, formatTime } from './core/speedrun.js';
import { Hud } from './ui/hud.js';
import { Dialogue } from './ui/dialogue.js';
import { Reader } from './ui/reader.js';
import { ScreenFx } from './ui/screenFx.js';

const canvas = document.getElementById('game');
const screens = {
  title: document.getElementById('title'),
  pause: document.getElementById('pause'),
  files: document.getElementById('files'),
  ready: document.getElementById('ready'),
  breached: document.getElementById('breached'),
  tbc: document.getElementById('tbc'),
  quit: document.getElementById('quit'),
  controls: document.getElementById('controls'),
  achievements: document.getElementById('achievements'),
  settings: document.getElementById('settings'),
  select: document.getElementById('select'),
  confirm: document.getElementById('confirm'),
};

// ---------- Loading ----------
// Building the game takes a moment. Between the big steps, move the title
// screen's progress bar on and let the page draw it (this module can await
// at the top level) before carrying on.
async function loadStep(fraction, text) {
  const percent = Math.round(fraction * 100);
  document.getElementById('loading-fill').style.width = `${Math.max(4, percent)}%`;
  document.getElementById('loading-text').textContent = text;
  document.getElementById('loading').setAttribute('aria-valuenow', String(percent));
  // (A frame, or 100 ms if the tab is in the background and not drawing.)
  await new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 0));
    setTimeout(resolve, 100);
  });
}

// ---------- Setup ----------
await loadStep(0.08, 'Starting the renderer…');
const gfx = new GameRenderer(canvas);
// The quality preset to start with (see Graphics quality below).
function initialQuality() {
  const param = new URLSearchParams(location.search).get('quality');
  if (QUALITY_PRESETS[param]) return param;
  return settings.quality === 'auto' ? detectQuality(gfx.renderer) : settings.quality;
}
const scene = new THREE.Scene();
setBurstScene(scene);
scene.background = new THREE.Color('#9fb4c8');
const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 120);

const input = new Input(canvas);
// On-screen controls for touch screens (Settings: Touch controls).
const touch = new TouchControls(input, { onPause: () => pauseGame() });
function touchWanted() {
  if (new URLSearchParams(location.search).has('touch')) return true;
  return settings.touch === 'on' || (settings.touch === 'auto' && touchScreen());
}
// Play without capturing the mouse: touch controls, or ?nolock when testing.
const freePlay = () => noLock || touch.enabled;
const hud = new Hud();
const dialogue = new Dialogue();
const reader = new Reader();
const fx = new ScreenFx();
const collision = new CollisionWorld();
await loadStep(0.18, 'Painting the walls…');
const materials = createMaterials(gfx.renderer, QUALITY_PRESETS[initialQuality()]);
const interactions = new Interactions(camera, collision, hud);
const ctx = { scene, collision, materials, interactions, hud };
await loadStep(0.35, 'Building Goob Co.…');
const world = buildBuilding(ctx);
await loadStep(0.6, 'Hiring your coworkers…');
const cast = createCast(ctx, world.props);
const player = new Player(camera, collision);
const viewmodel = new Viewmodel(materials);
const photo = new PhotoMode({ camera, viewmodel, hud, collision });

// ---------- Graphics quality ----------
// 'auto' starts from a guess based on the GPU and steps down if the frame
// rate can't keep up. ?quality=low|medium|high overrides it for this visit.
const qualityParam = new URLSearchParams(location.search).get('quality');
const qualityOverride = QUALITY_PRESETS[qualityParam] ? qualityParam : null;
let autoQuality = detectQuality(gfx.renderer);
function qualityName() {
  const choice = qualityOverride ?? settings.quality;
  return choice === 'auto' ? autoQuality : choice;
}
// ?shadows=none|sun|all, ?contactShadows=0..1, ?normalMaps=0|1 and ?msaa=0|4
// override those parts of the preset (for tracking down rendering problems).
const presetTweaks = {};
for (const key of ['shadows', 'contactShadows', 'normalMaps', 'msaa']) {
  const value = new URLSearchParams(location.search).get(key);
  if (value === null) continue;
  presetTweaks[key] = key === 'shadows' ? value : key === 'normalMaps' ? value === '1' : Number(value);
}
const tweakedPresets = new Map();
function presetFor(name) {
  if (!tweakedPresets.has(name)) tweakedPresets.set(name, { ...QUALITY_PRESETS[name], ...presetTweaks });
  return tweakedPresets.get(name);
}
function applyQuality() {
  const preset = presetFor(qualityName());
  if (gfx.preset !== preset) gfx.applyPreset(preset);
  world.lights.setCount(preset.lights);
  world.setShadows(preset.shadows, gfx.renderer);
  setContactShadowStrength(preset.contactShadows);
  materials.regenerate(preset);
}
gfx.setup(scene, camera, viewmodel, presetFor(qualityName()));
world.lights.setCount(presetFor(qualityName()).lights);
world.setShadows(presetFor(qualityName()).shadows, gfx.renderer);
setContactShadowStrength(presetFor(qualityName()).contactShadows);
materials.regenerate(presetFor(qualityName()));

// On Auto: if play runs under 40 fps for 5 seconds, drop a preset.
const frameWatch = { time: 0, frames: 0 };
function watchFrameRate(dt) {
  if (state !== 'playing' || qualityOverride || settings.quality !== 'auto') {
    frameWatch.time = frameWatch.frames = 0;
    return;
  }
  frameWatch.time += dt;
  frameWatch.frames += 1;
  if (frameWatch.time < 5) return;
  const fps = frameWatch.frames / frameWatch.time;
  frameWatch.time = frameWatch.frames = 0;
  const lower = lowerQuality(autoQuality);
  if (fps >= 40 || !lower) return;
  autoQuality = lower;
  applyQuality();
  hud.toast(`Graphics set to ${QUALITY_PRESETS[lower].label} to keep things smooth.`, 3);
}

// Spots link through doorways whether the door is open or not (a shut door
// then blocks spreading or walking along that link), and people never block.
const goobPassable = new Set([
  ...world.doors.flatMap((d) => [d.collider, d.openCollider]),
  ...world.elevator.doors.map((d) => d.collider),
  ...cast.all.map((n) => n.collider),
]);
const peopleColliders = cast.all.map((n) => n.collider);
for (const c of peopleColliders) c.person = true; // the player never gets shoved out of these
await loadStep(0.72, 'Mapping where goob can go…');
const goobGraph = new GoobGraph(collision, goobPassable, {
  // Shut doors (including the elevator's) stop goob spreading between rooms.
  doors: [...world.doors.map((d) => d.collider), ...world.elevator.doors.map((d) => d.collider)],
  people: new Set(peopleColliders),
}).build(world);
const goob = new GoobSystem(scene, goobGraph, collision);
// (Twice as fast during the lockdown at the end.)
goob.spreadSpeed = () => difficulty().goobSpread * (chapter?.state === 'ESCAPE' ? 2 : 1);

// Infected walk through each other but not through doors (they can't open
// them), and see through each other and past open door panels.
const sightIgnore = new Set([...peopleColliders, ...world.doors.map((d) => d.openCollider)]);
const vacuum = new Vacuum({ viewmodel, hud, scene, collision, sightIgnore });
vacuum.onFull = () => unlock('fullTank');
const antidote = new Antidote({ viewmodel, hud, scene, collision, sightIgnore });
const spill = new Spill({ scene, materials, player, camera, viewmodel, goob, fx, hud, world, cast });
await loadStep(0.84, 'Writing chapter 1…');
const chapter = new Chapter1({
  ctx, world, player, cast, hud, dialogue, reader, interactions, fx, goob, graph: goobGraph, vacuum, antidote, spill,
  sightIgnore, onEnd: endChapter, onBreach: suitBreached,
});

// Everything solid casts and catches real shadows (when the preset has them):
// people, doors, the elevator, props and goob. (The building's static
// geometry sets this itself.)
scene.traverse((o) => {
  if (!o.isMesh || o.castShadow) return;
  const m = Array.isArray(o.material) ? o.material[0] : o.material;
  if (!m?.isMeshLambertMaterial || m.transparent) return;
  o.castShadow = true;
  o.receiveShadow = true;
});
// Every checkpoint is also the autosave.
// (The autosave keeps the speedrun timer too.)
chapter.onCheckpoint = (checkpoint) => saveGame({ ...checkpoint, run: runSnapshot() });
// The automatic front doors open for people walking about (cured, or not
// infected), and for the infected only where they can open doors (Hard).
world.doorSensors = () => [...cast.all, ...chapter.ch2.wing.prisoners.map((q) => q.npc)].filter((n) => n.person.root.visible
  && (n.infected ? difficulty().infectedOpenDoors : n.cured || !!n.path || n.mode === 'route'));
// People standing in an elevator car ride up and down with it.
for (const e of [world.elevator, world.secretElevator, world.gantryElevator]) {
  e.riders = () => [...cast.all, ...chapter.ch2.wing.prisoners.map((q) => q.npc)].filter((n) => n.person.root.visible);
}
cast.setEnv({
  player,
  nav: new Navigation(goobGraph),
  collision,
  moveIgnore: new Set(peopleColliders),
  sightIgnore,
  isHostile: () => chapter.hostile,
  isNoisy: () => vacuum.noisy > 0 || antidote.spraying,
  attackers: () => cast.all.filter((n) => n.brain && (n.brain.state === 'windup' || n.brain.state === 'recover')).length,
  onHit: (npc) => {
    if (params.has('report')) console.log(`[report] hit by ${npc.name} at ${npc.pos.x.toFixed(2)}, ${npc.pos.z.toFixed(2)}`);
    if (!params.has('peaceful')) chapter.hurtPlayer(npc);
  },
  // Everyone stands still while Dale's on the intercom (after the freezer
  // is locked), and while you're spraying the antidote.
  hold: () => chapter.state === 'DALE_CALL' || antidote.spraying,
  // Everyone, so people walking somewhere can wait for whoever's in front.
  people: () => cast.all,
  canOpenDoors: () => difficulty().infectedOpenDoors,
  canAttack: () => difficulty().infectedAttack,
  openDoorsNear: (npc) => world.openDoorsNear(npc),
});
let closestEver = null; // see step()
let autoChaseIn = 0; // see step()
let gameTime = 0;
let lastStep = 0; // footstep counter for sounds

// ---------- Menus ----------
// 'title' | 'playing' | 'paused' | 'ended' | 'quit'. Gameplay runs while the pointer is locked.
let state = 'title';

function showScreen(name) {
  for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
  screens[name]?.querySelector('button')?.focus();
}

function goToTitle() {
  state = 'title';
  // Continue picks up from the autosave, if there is one.
  document.getElementById('menu-continue').hidden = !loadGame();
  updateTitleExtras();
  showScreen('title');
}

// The title screen's Achievements count, and Chapter select once you've
// finished a chapter.
function updateTitleExtras() {
  document.getElementById('menu-achievements').textContent = `Achievements (${earnedCount()}/${ACHIEVEMENTS.length})`;
  document.getElementById('menu-select').hidden = !earned('chapter1') && !earned('chapter2');
  // Best times, per chapter: each difficulty that has one.
  const times = bestTimes();
  const parts = [];
  for (const n of [1, 2]) {
    const each = Object.keys(DIFFICULTIES)
      .filter((d) => times[`${n}-${d}`] !== undefined)
      .map((d) => `${DIFFICULTIES[d].label} ${formatTime(times[`${n}-${d}`])}`);
    if (each.length) parts.push(`Chapter ${n}: ${each.join(', ')}`);
  }
  const best = document.getElementById('best-times');
  best.hidden = !parts.length;
  best.textContent = `Best times · ${parts.join(' · ')}`;
}

function endChapter({ title, text, hint } = {}) {
  state = 'ended';
  // Achievements for finishing (Airtight: no suit breach since the start).
  const hard = settings.difficulty === 'hard';
  if (chapter.chapter === 1) {
    unlock('chapter1');
    if (hard) unlock('chapter1Hard');
    if (!chapter.breaches) unlock('noBreach1');
  } else {
    unlock('chapter2');
    if (hard) unlock('chapter2Hard');
  }
  clearSave(); // the chapter is finished; nothing to continue
  const result = finishRun();
  let timeText = `Time: ${formatTime(result.time)}`;
  if (result.newBest) timeText += result.best === null ? ` · your first ${difficulty().label} time` : ` · new best on ${difficulty().label} (was ${formatTime(result.best)})`;
  else if (result.best !== null && result.valid) timeText += ` · best on ${difficulty().label}: ${formatTime(result.best)}`;
  else if (!result.valid) timeText += ' · (not from the start, so no best time)';
  document.getElementById('tbc-time').textContent = timeText;
  if (document.pointerLockElement) document.exitPointerLock();
  document.getElementById('tbc-heading').textContent = title ?? 'To be continued';
  document.getElementById('tbc-text').textContent = text ?? '';
  document.getElementById('tbc-hint').textContent = hint ?? '';
  showScreen('tbc');
}

// Game over: the suit breached, or (with title/text) something else, like
// being sealed in by the lockdown at the end.
function suitBreached({ title, text } = {}) {
  state = 'ended';
  if (document.pointerLockElement) document.exitPointerLock();
  document.getElementById('breached-heading').textContent = title ?? 'Suit breached';
  document.getElementById('breached-text').textContent = text ?? 'The goob got in. You feel... surprisingly happy.';
  document.getElementById('breach-retry').hidden = !chapter.hasCheckpoint;
  showScreen('breached');
}

input.onLockChange = (locked) => {
  if (locked) {
    state = 'playing';
    showScreen(null);
  } else if (state === 'playing') {
    pauseGame();
  }
};

function pauseGame() {
  if (state !== 'playing') return;
  state = 'paused';
  updateFilesButton();
  showKeyGuide();
  showScreen('pause');
}

// Capture the mouse to start playing (or, when testing with ?nolock, just go).
function beginPlay() {
  // On a phone: fill the screen and turn sideways, where the browser allows it.
  if (touch.enabled && !noLock && !document.fullscreenElement) {
    document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
      .then(() => screen.orientation?.lock?.('landscape'))
      .catch(() => {});
  }
  if (freePlay()) {
    state = 'playing';
    showScreen(null);
  } else {
    input.lock();
  }
}

// ---------- Starting over: ask first if it would replace your save ----------
let confirmGo = null;
let confirmBack = 'title';
function confirmThen(back, go) {
  const saved = loadGame();
  if (!saved) {
    go();
    return;
  }
  confirmGo = go;
  confirmBack = back;
  document.getElementById('confirm-text').textContent = `This replaces your saved game (chapter ${saved.chapter ?? 1}). Continue won't pick it up again.`;
  showScreen('confirm');
}
document.getElementById('confirm-yes').addEventListener('click', () => {
  const go = confirmGo;
  confirmGo = null;
  go?.();
});
document.getElementById('confirm-no').addEventListener('click', () => {
  confirmGo = null;
  showScreen(confirmBack);
});

// A chapter from the start, or (stage) from a point in it.
function newGame(n, stage = null) {
  clearSave();
  chapter.start(n);
  if (stage) chapter.skipTo(stage);
  // (Only a run from the very start can set a best time.)
  startRun(n, !stage);
  beginPlay();
}
document.getElementById('menu-play').addEventListener('click', () => confirmThen('title', () => newGame(1)));
document.getElementById('menu-play2').addEventListener('click', () => confirmThen('title', () => newGame(2)));

// ---------- Achievements: the list (title screen) and the pop-up ----------
function showAchievements() {
  const list = document.getElementById('achievement-list');
  list.innerHTML = '';
  for (const a of ACHIEVEMENTS) {
    const li = document.createElement('li');
    li.className = earned(a.id) ? 'earned' : 'locked';
    const title = document.createElement('b');
    title.textContent = a.title;
    const text = document.createElement('span');
    const p = progress(a);
    text.textContent = p !== null && !earned(a.id) ? `${a.text} (${p}/${a.goal})` : a.text;
    li.append(title, text);
    list.appendChild(li);
  }
  document.getElementById('achievements-count').textContent = `${earnedCount()} of ${ACHIEVEMENTS.length} earned`;
  showScreen('achievements');
}
document.getElementById('menu-achievements').addEventListener('click', showAchievements);
document.getElementById('achievements-back').addEventListener('click', () => showScreen('title'));

const achievementEl = document.getElementById('achievement');
let achievementHide = 0;
onAchievement((a) => {
  document.getElementById('achievement-title').textContent = a.title;
  document.getElementById('achievement-text').textContent = a.text;
  achievementEl.hidden = false;
  achievementEl.classList.remove('show');
  void achievementEl.offsetWidth; // (restart the slide-in)
  achievementEl.classList.add('show');
  sfx.ding();
  clearTimeout(achievementHide);
  achievementHide = setTimeout(() => { achievementEl.hidden = true; }, 4500);
  updateTitleExtras();
  if (params.has('report')) console.log(`[report] achievement: ${a.title}`);
});

// ---------- Chapter select (once you've finished a chapter) ----------
const SELECT = [
  {
    n: 1, title: 'Chapter 1: The Infection', done: 'chapter1',
    stages: [
      [null, 'The morning'], ['TO_LOCKERS', 'Suit up'], ['TO_FREEZER', 'The delivery'], ['GET_VACUUM', 'The spill'],
      ['CLEANUP', 'Clean up the goob'], ['SECURE', 'Bins in the freezer'], ['LOCK_FREEZER', 'Lock the freezer'],
      ['GET_ANTIDOTE', 'The antidote'], ['CURE', 'The cure'], ['INVESTIGATE', 'Investigate'], ['ESCAPE', 'Get out'],
    ],
  },
  {
    n: 2, title: 'Chapter 2: The True Facility', done: 'chapter2',
    stages: [
      [null, 'The letter'], ['C2_INFILTRATE', 'The hidden elevator'], ['C2_KEYCARD', 'B3: the keycard'], ['C2_CONTROL', 'The control room'],
      ['C2_CURE', 'Open the cells'], ['C2_FUSES', 'The fuses'], ['C2_WING', 'The isolation wing'], ['C2_ISOLATION', 'Free the isolated'],
      ['C2_LEAVE', 'Everyone out'], ['C2_AFTER', 'You\'re not done'], ['C2_FIND', 'Find Victoria'], ['C2_LOCKDOWN', 'Lockdown'],
      ['C2_KIM', 'Officer Kim'], ['C2_DEFEND', 'Hold the lobby'], ['C2_TRANSMITTERS', 'The transmitters'], ['C2_CLEANUP', 'The flood'],
      ['C2_BLOB', 'Batch 8'], ['C2_EVIDENCE', 'The shredded records'], ['C2_HOSTAGES', 'The hostages'], ['C2_NIGHTSHIFT', 'The night shift'],
      ['C2_ROOF', 'The roof'], ['C2_BOSS', 'Victoria\'s suit'], ['C2_CHASE', 'The chase'], ['C2_ESCORT', 'Lead them out'],
      ['C2_DRIVE', 'The drive'], ['C2_GATE', 'The gate'], ['C2_CARGO', 'The cargo pods'], ['C2_CODE', 'The bunker code'],
      ['C2_ABORT', 'Abort the launch'], ['C2_VALVES', 'The fuel valves'], ['C2_GANTRY', 'The gantry'], ['C2_FINAL', 'Mars 7'],
    ],
  },
];
function showSelect() {
  const columns = document.getElementById('select-columns');
  columns.innerHTML = '';
  for (const c of SELECT) {
    const col = document.createElement('div');
    col.className = 'select-column';
    const h = document.createElement('h3');
    h.textContent = c.title;
    col.appendChild(h);
    if (!earned(c.done)) {
      const p = document.createElement('p');
      p.className = 'hint';
      p.textContent = `Finish chapter ${c.n} to unlock it.`;
      col.appendChild(p);
    } else {
      const list = document.createElement('div');
      list.className = 'select-list';
      c.stages.forEach(([stage, label], i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = `${i + 1}. ${label}`;
        b.id = `select-${c.n}-${stage ?? 'START'}`;
        b.addEventListener('click', () => {
          startAudio();
          sfx.ui();
          confirmThen('select', () => newGame(c.n, stage));
        });
        list.appendChild(b);
      });
      col.appendChild(list);
    }
    columns.appendChild(col);
  }
  showScreen('select');
}
document.getElementById('menu-select').addEventListener('click', showSelect);
document.getElementById('select-back').addEventListener('click', () => showScreen('title'));
document.getElementById('menu-continue').addEventListener('click', () => {
  const saved = loadGame();
  chapter.start(saved?.chapter ?? 1);
  if (saved) chapter.restoreCheckpoint(saved);
  resumeRun(saved?.chapter ?? 1, saved?.run);
  beginPlay();
});
document.getElementById('pause-resume').addEventListener('click', () => beginPlay());

// ---------- Debug: chapter 2's stages in order (for ] and [) ----------
const CHAPTER2_STAGES = [
  'C2_INFILTRATE', 'C2_KEYCARD', 'C2_CONTROL', 'C2_CURE', 'C2_FUSES', 'C2_WING', 'C2_ISOLATION', 'C2_LEAVE',
  'C2_AFTER', 'C2_FIND', 'C2_LOCKDOWN', 'C2_KIM', 'C2_DEFEND',
  'C2_TRANSMITTERS', 'C2_CLEANUP', 'C2_BLOB', 'C2_EVIDENCE', 'C2_HOSTAGES', 'C2_NIGHTSHIFT', 'C2_ROOF', 'C2_BOSS', 'C2_CHASE', 'C2_ESCORT',
  'C2_DRIVE', 'C2_GATE', 'C2_CARGO', 'C2_CODE', 'C2_ABORT', 'C2_VALVES', 'C2_GANTRY', 'C2_FINAL',
];
// In-between states count as the stage they belong to.
const CHAPTER2_ALIASES = {
  C2_LETTER: 'C2_INFILTRATE', C2_RIDE: 'C2_INFILTRATE', C2_END: 'C2_LEAVE', C2_OVERRIDE: 'C2_AFTER', C2_COPS: 'C2_AFTER',
  C2_MESSAGE: 'C2_FIND', C2_RADIO: 'C2_ESCORT',
};
function chapter2Stage(state, step) {
  const at = CHAPTER2_STAGES.indexOf(CHAPTER2_ALIASES[state] ?? state);
  if (at < 0) return step > 0 ? CHAPTER2_STAGES[0] : null;
  return CHAPTER2_STAGES[at + step] ?? null;
}

// ---------- Controls: rebinding (from the title or pause menu), and the key guide ----------
let controlsFrom = 'title';
let waitingFor = null; // { id, button } while waiting for a key

function renderControls() {
  const list = document.getElementById('controls-list');
  list.innerHTML = '';
  for (const action of ACTIONS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = `bind-${action.id}`;
    const label = document.createElement('span');
    label.textContent = action.label;
    const key = document.createElement('kbd');
    key.textContent = keyboardKeyOf(action.id);
    button.append(label, key);
    button.addEventListener('click', () => startWaiting(action.id, button, key));
    list.appendChild(button);
  }
}

function startWaiting(id, button, key) {
  stopWaiting();
  waitingFor = { id, button };
  input.capturing = true;
  button.classList.add('waiting');
  key.textContent = 'Press a key…';
}

function stopWaiting() {
  if (waitingFor) waitingFor.button.classList.remove('waiting');
  waitingFor = null;
  // (A tick later, so the key that finished it isn't read by the game.)
  setTimeout(() => { input.capturing = false; }, 0);
}

function finishWaiting(code) {
  const { id } = waitingFor;
  const hint = document.getElementById('controls-hint');
  if (RESERVED.has(code)) {
    hint.textContent = `${keyName(code)} is kept for menus and debugging. Pick another key.`;
    return;
  }
  const swapped = bind(id, code);
  hint.textContent = swapped
    ? `${keyName(code)} was ${swapped.label.toLowerCase()}; that's on ${keyboardKeyOf(swapped.id)} now.`
    : 'Saved. Click another action to change it, or go back.';
  stopWaiting();
  renderControls();
  showKeyGuide();
}

window.addEventListener('keydown', (e) => {
  if (!waitingFor) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.code === 'Escape') {
    stopWaiting();
    renderControls();
    return;
  }
  finishWaiting(e.code);
}, true);
// A mouse button binds that button (and the click it makes doesn't press
// whatever's under the pointer).
let swallowClick = false;
window.addEventListener('mousedown', (e) => {
  if (!waitingFor) return;
  e.preventDefault();
  e.stopPropagation();
  swallowClick = true;
  finishWaiting(`Mouse${e.button}`);
}, true);
window.addEventListener('click', (e) => {
  if (!swallowClick) return;
  swallowClick = false;
  e.preventDefault();
  e.stopPropagation();
}, true);
window.addEventListener('contextmenu', (e) => { if (waitingFor || state === 'controls') e.preventDefault(); });

function showControls(from) {
  controlsFrom = from;
  state = from === 'pause' ? 'paused' : state;
  document.getElementById('controls-hint').textContent = 'Click an action, then press the key or mouse button you want for it. Esc cancels.';
  renderControls();
  showScreen('controls');
}

document.getElementById('controls-back').addEventListener('click', () => {
  stopWaiting();
  showKeyGuide();
  showScreen(controlsFrom);
});
document.getElementById('controls-reset').addEventListener('click', () => {
  stopWaiting();
  resetBindings();
  document.getElementById('controls-hint').textContent = 'Back to the default keys.';
  renderControls();
  showKeyGuide();
});

// The keys that matter in the chapter you're playing, under the pause menu
// (and the hint line on the title screen), with your bindings.
function showKeyGuide() {
  const k = keyboardKeyOf;
  const rows = [
    ['Move', `${k('forward')} ${k('left')} ${k('back')} ${k('right')}`],
    ['Run / jump', `${k('run')} / ${k('jump')}`],
    ['Interact, talk, doors', k('interact')],
    ['Vacuum goob (hold)', k('vacuum')],
    ['Air blast', k('blast')],
    ['Antidote (hold)', k('antidote')],
  ];
  if (chapter.chapter === 2) {
    rows.push(
      ['Crouch: guards and cameras see you from half as far', k('crouch')],
      ['Knock out a guard: air blast, up close', k('blast')],
      ['Car: gas / brake, steer', `${k('forward')} / ${k('back')}, ${k('left')} ${k('right')}`],
      ['Car: handbrake / get out', `${k('jump')} / ${k('interact')}`],
    );
  } else {
    rows.push(['Crouch', k('crouch')], ['Let go of a bin', k('letGo')]);
  }
  rows.push(['Files', k('files')], ['Photo mode', k('photo')], ['Pause', 'Esc']);
  const guide = document.getElementById('pause-keys');
  guide.innerHTML = '';
  for (const [what, key] of rows) {
    const label = document.createElement('span');
    label.textContent = what;
    const kbd = document.createElement('kbd');
    kbd.textContent = key;
    guide.append(kbd, label);
  }
  document.getElementById('title-keys').innerHTML =
    `${k('forward')}${k('left')}${k('back')}${k('right')} move (in the car: gas, brake, steer) · Mouse look · ${k('interact')} interact · ${k('run')} run · ${k('jump')} jump · Esc pause<br>`
    + `${k('crouch')} crouch · Vacuum: ${k('vacuum').toLowerCase()} suck · ${k('blast').toLowerCase()} blast · ${k('antidote')} antidote · ${k('letGo')} let go of a bin · ${k('files')} files`;
}
showKeyGuide();

// ---------- Files screen (J in game, or from the pause menu) ----------
function showFiles() {
  const list = document.getElementById('files-list');
  const found = chapter.files.filter((f) => f.found);
  document.getElementById('files-count').textContent = `${found.length} of ${chapter.files.length} found`;
  document.getElementById('files-collect').textContent = collectiblesText();
  list.innerHTML = '';
  const titleEl = document.getElementById('files-reader-title');
  const bodyEl = document.getElementById('files-reader-body');
  const show = (file) => {
    titleEl.textContent = file.title;
    bodyEl.textContent = file.body;
  };
  if (!found.length) {
    titleEl.textContent = 'Nothing yet';
    bodyEl.textContent = 'Files you find lying around the building (folders, printouts, sticky notes) are kept here.';
  }
  for (const item of found) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = item.file.title;
    button.addEventListener('click', () => show(item.file));
    button.addEventListener('focus', () => show(item.file));
    list.appendChild(button);
  }
  if (found.length) show(found[found.length - 1].file);
  state = 'files';
  if (document.pointerLockElement) document.exitPointerLock();
  showScreen('files');
}

// What else there is to find in this chapter (the files screen).
function collectiblesText() {
  const parts = [];
  if (chapter.chapter === 1) {
    parts.push(`Vacuum upgrades ${chapter.upgrades.filter((u) => u.taken).length}/${chapter.upgrades.length}`);
  } else {
    const extras = chapter.ch2.extras.filter((e) => e.kind !== 'badge');
    parts.push(`Extras ${extras.filter((e) => e.taken).length}/${extras.length}`, `Badges ${chapter.ch2.badgesFound}/${chapter.ch2.extras.length - extras.length}`);
  }
  parts.push(`Achievements ${earnedCount()}/${ACHIEVEMENTS.length}`);
  return parts.join(' · ');
}

function updateFilesButton() {
  const found = chapter.files.filter((f) => f.found).length;
  document.getElementById('pause-files').textContent = `Files (${found}/${chapter.files.length})`;
}
chapter.onFileFound = updateFilesButton;
chapter.hauler.canSend = () => debug; // R sends a bin to the freezer (debug only)
document.getElementById('pause-files').addEventListener('click', showFiles);
document.getElementById('files-back').addEventListener('click', () => beginPlay());

// Difficulty button on the title screen: switches between the options and
// remembers the choice.
const difficultyButton = document.getElementById('menu-difficulty');
function showDifficulty() {
  difficultyButton.textContent = `Difficulty: ${difficulty().label}`;
  document.getElementById('difficulty-note').textContent = difficulty().description;
}
difficultyButton.addEventListener('click', () => {
  const keys = Object.keys(DIFFICULTIES);
  settings.difficulty = keys[(keys.indexOf(settings.difficulty) + 1) % keys.length];
  saveSettings();
  showDifficulty();
});
showDifficulty();

// ---------- Settings screen ----------
// One row per setting; clicking a row (or → on it) steps to the next value,
// ← to the previous one. Everything is saved as soon as it changes.
const percent = (v) => `${Math.round(v * 100)}%`;
const steps = (lo, hi, step) => Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => Math.round((lo + i * step) * 100) / 100);
const SETTING_ROWS = [
  { key: 'volume', label: 'Volume', values: steps(0, 1, 0.1), show: percent },
  { key: 'music', label: 'Music', values: steps(0, 1, 0.1), show: percent },
  { key: 'effects', label: 'Sound effects', values: steps(0, 1, 0.1), show: percent },
  { key: 'look', label: 'Look sensitivity', values: steps(0.3, 3, 0.1), show: (v) => `${v.toFixed(1)}×` },
  { key: 'invertY', label: 'Invert look up/down', values: [false, true], show: (v) => (v ? 'On' : 'Off') },
  { key: 'fov', label: 'Field of view', values: steps(55, 100, 5), show: (v) => `${v}°` },
  {
    key: 'quality', label: 'Graphics', values: QUALITY_CHOICES,
    show: (v) => (v === 'auto' ? `Auto (${QUALITY_PRESETS[autoQuality].label})` : QUALITY_PRESETS[v].label),
  },
  { key: 'timer', label: 'Speedrun timer', values: [false, true], show: (v) => (v ? 'On' : 'Off') },
  { key: 'touch', label: 'Touch controls', values: ['auto', 'on', 'off'], show: (v) => ({ auto: 'Auto', on: 'On', off: 'Off' })[v] },
];

// Put the saved settings into effect.
function applySettings() {
  setVolume(settings.volume);
  setMix(settings.music, settings.effects);
  camera.fov = settings.fov;
  camera.updateProjectionMatrix();
  touch.setEnabled(touchWanted());
  setTouchNames(touch.enabled);
}
applySettings();

function stepSetting(row, dir) {
  const { values } = row;
  // (The nearest listed value, in case the saved one isn't on the list.)
  let i = 0;
  values.forEach((v, j) => {
    if (typeof v === 'number' ? Math.abs(v - settings[row.key]) < Math.abs(values[i] - settings[row.key]) : v === settings[row.key]) i = j;
  });
  settings[row.key] = values[(i + dir + values.length) % values.length];
  startAudio();
  sfx.ui();
  saveSettings();
  if (row.key === 'quality') applyQuality();
  applySettings();
  renderSettings();
}

const settingsList = document.getElementById('settings-list');
function renderSettings() {
  const focused = document.activeElement?.dataset?.setting;
  settingsList.textContent = '';
  for (const row of SETTING_ROWS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.setting = row.key;
    button.innerHTML = `<span>${row.label}</span><span class="setting-value">‹ ${row.show(settings[row.key])} ›</span>`;
    button.addEventListener('click', (e) => {
      // (A click on the left part of the value steps back.)
      const value = button.querySelector('.setting-value').getBoundingClientRect();
      stepSetting(row, e.clientX && e.clientX < value.left + value.width / 3 ? -1 : 1);
    });
    settingsList.append(button);
    if (row.key === focused) button.focus();
  }
}

let settingsFrom = 'title';
function showSettings(from) {
  settingsFrom = from;
  renderSettings();
  showScreen('settings');
}
document.getElementById('menu-settings').addEventListener('click', () => showSettings('title'));
document.getElementById('pause-settings').addEventListener('click', () => showSettings('pause'));
document.getElementById('settings-back').addEventListener('click', () => showScreen(settingsFrom));
document.getElementById('settings-keys').addEventListener('click', () => showControls('settings'));
window.addEventListener('keydown', (e) => {
  const row = SETTING_ROWS.find((r) => r.key === document.activeElement?.dataset?.setting);
  if (!row || screens.settings.hidden || !['ArrowLeft', 'ArrowRight'].includes(e.code)) return;
  stepSetting(row, e.code === 'ArrowRight' ? 1 : -1);
  e.preventDefault();
});

// Any menu button starts the audio (browsers need a click first) and blips.
for (const button of document.querySelectorAll('.menu button')) {
  button.addEventListener('click', () => {
    startAudio();
    sfx.ui();
  });
}
document.getElementById('ready-play').addEventListener('click', () => beginPlay());
document.getElementById('breach-retry').addEventListener('click', () => {
  chapter.restoreCheckpoint();
  if (freePlay()) {
    state = 'playing';
    showScreen(null);
    return;
  }
  state = 'paused'; // the next successful mouse capture resumes play
  input.lock();
});
document.getElementById('breach-title').addEventListener('click', goToTitle);
// Right mouse is the vacuum blast, so no context menu over the game.
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('contextmenu', (e) => { if (input.locked) e.preventDefault(); });
// If the browser refuses to capture the mouse (it does for about a second
// after Esc), ask for one more click instead of silently doing nothing.
input.onLockError = () => {
  if (state === 'title' || state === 'paused') showScreen('ready');
};
document.getElementById('pause-title').addEventListener('click', goToTitle);
document.getElementById('tbc-title').addEventListener('click', goToTitle);
document.getElementById('quit-back').addEventListener('click', goToTitle);
document.getElementById('menu-quit').addEventListener('click', () => {
  // Browsers only let scripts close tabs they opened, so fall back to a goodbye screen.
  window.close();
  state = 'quit';
  showScreen('quit');
});

// Arrow keys (or a gamepad's d-pad / left stick) move between menu options;
// Enter/Space (or the A button) press the focused one, B goes back.
function menuButtons() {
  const screen = Object.values(screens).find((el) => !el.hidden);
  return screen ? [...screen.querySelectorAll('button')].filter((b) => !b.hidden && !b.disabled && b.offsetParent) : [];
}
function moveFocus(step) {
  const buttons = menuButtons();
  if (!buttons.length) return;
  const i = buttons.indexOf(document.activeElement);
  const next = i < 0 ? 0 : i + step;
  buttons[(next + buttons.length) % buttons.length].focus();
}
window.addEventListener('keydown', (e) => {
  if (state === 'playing' || !['ArrowUp', 'ArrowDown'].includes(e.code)) return;
  moveFocus(e.code === 'ArrowDown' ? 1 : -1);
  e.preventDefault();
});
let padWas = {};
function pollGamepad() {
  requestAnimationFrame(pollGamepad);
  const pad = navigator.getGamepads?.().find(Boolean);
  if (!pad || state === 'playing') {
    padWas = {};
    return;
  }
  const down = (i) => !!pad.buttons[i]?.pressed;
  const x = pad.axes[0] ?? 0;
  const y = pad.axes[1] ?? 0;
  const now = {
    up: down(12) || y < -0.6, down: down(13) || y > 0.6, left: down(14) || x < -0.6, right: down(15) || x > 0.6,
    a: down(0), b: down(1),
  };
  const pressed = (k) => now[k] && !padWas[k];
  if (pressed('up')) moveFocus(-1);
  if (pressed('down')) moveFocus(1);
  const row = SETTING_ROWS.find((r) => r.key === document.activeElement?.dataset?.setting);
  if (row && (pressed('left') || pressed('right'))) stepSetting(row, pressed('right') ? 1 : -1);
  if (pressed('a') && document.activeElement?.tagName === 'BUTTON') document.activeElement.click();
  if (pressed('b')) menuButtons().find((b) => /-(back|no|resume)$/.test(b.id))?.click();
  padWas = now;
}
pollGamepad();

// ---------- Debug ----------
// Backquote (`) toggles the readout. While it's on: N toggles noclip,
// V cycles the graphics preset (for comparing), G removes all goob,
// K cures everyone (during the cure objective), L marks every file as found,
// H lands a hit on the chapter 2 boss, P saves a checkpoint now (autosave), I toggles an infinite vacuum tank, R (while pushing a bin) sends it to the freezer.
// URL options:
//   ?debug          start with the readout on
//   ?shot           skip the title screen (for screenshots)
//   ?stage=NAME     skip ahead: TO_LOCKERS, TO_FREEZER, GET_VACUUM, CLEANUP, SECURE,
//                   LOCK_FREEZER, GET_ANTIDOTE or CURE
//   ?goobspots      show every spot goob can spread to
//   ?peaceful       infected still chase but their hits do nothing (for testing)
//   ?report=Name    after the simulation, log open doors and where Name is
//   ?npcat=Name,x,y,z   place a coworker (testing)
//   ?difficulty=hard   play on a difficulty without changing the saved setting
//   ?at=x,y,z,yaw,pitch   start at a position (angles in degrees)
//   ?sim=seconds    fast-forward the game at load
//   ?nolock         act as if the mouse is captured (for automated testing)
//   ?keys=KeyE:0,KeyW:2   after ?sim, tap E then hold W for 2 s (?after=N runs N s more)
const params = new URLSearchParams(location.search);
// ?perf: time each part of a frame (testing what's slow; see the report
// after the simulation).
const perfTotals = params.has('perf') ? {} : null;
let perfFrames = 0;
// (Declared up here: the startup simulation runs the frame code early.)
let bubbleIn = 0; // see bubbleNearbyGoob
const timerEl = document.getElementById('timer'); // see showTimer
let timerShown = '';
let debug = params.has('debug');
const noLock = params.has('nolock');
// ?nohud: hide the HUD (clean screenshots, e.g. for the trailers).
if (params.has('nohud')) document.body.classList.add('nohud');
// ?god: guards and cameras never catch you, no suit damage (testing).
if (params.has('god')) chapter.god = true;
// ?earn=chapter1,chapter2: earn those achievements now (testing chapter select).
for (const id of (params.get('earn') ?? '').split(',').filter(Boolean)) unlock(id);
if (DIFFICULTIES[params.get('difficulty')]) {
  settings.difficulty = params.get('difficulty'); // for this visit only, not saved
  showDifficulty();
}

// ?chapter=2 starts chapter 2 (testing).
chapter.start(params.get('chapter') === '2' ? 2 : 1);
if (params.has('stage')) chapter.skipTo(params.get('stage'));
// ?audio: start the sound right away (testing; normally a menu click does).
if (params.has('audio')) startAudio();
const at = params.get('at')?.split(',').map(Number);
if (at?.length >= 3 && at.every(Number.isFinite)) {
  player.spawn({ x: at[0], y: at[1], z: at[2], yaw: THREE.MathUtils.degToRad(at[3] ?? 0) });
  player.pitch = THREE.MathUtils.degToRad(at[4] ?? 0);
  player.updateCamera();
}
// ?carat=x,z,headingDegrees: put your car there, with you in it (testing
// the drive to the launch site; use with ?stage=C2_DRIVE).
const carAt = params.get('carat')?.split(',').map(Number);
if (carAt && chapter.state === 'C2_DRIVE') {
  chapter.yourCar.car.place(carAt[0], carAt[1], THREE.MathUtils.degToRad(carAt[2] ?? 0));
  chapter.yourCar.car.onUse();
}
// ?look=yawDegrees,pitchDegrees: turn the view (testing; works in bed too).
const look = params.get('look')?.split(',').map(Number);
if (look) {
  player.yaw = THREE.MathUtils.degToRad(look[0]);
  player.pitch = THREE.MathUtils.degToRad(look[1] ?? 0);
  player.updateCamera();
}
// ?probe: a handle for test scripts to read the game's state.
if (params.has('probe')) window.goobProbe = { player, input, touch, camera, vacuum, settings, goob, world, cast, chapter, antidote, endChapter, pauseGame, get state() { return state; } };
// ?routes: walking distances along part 2's whole route (testing its
// length), and whether its pickups are clear of furniture.
if (params.has('routes')) {
  const nav = new Navigation(goobGraph);
  const flat = (a, b) => {
    const route = nav.path(nav.nearest(new THREE.Vector3(...a)), nav.nearest(new THREE.Vector3(...b)), true) ?? [];
    let d = 0;
    for (let i = 1; i < route.length; i++) d += route[i].distanceTo(route[i - 1]);
    return d || Math.hypot(a[0] - b[0], a[2] - b[2]);
  };
  // Between floors: to the stairwell, up/down (about 11 m of stairs and
  // landings per floor), then on from the stairwell.
  const walk = (a, b) => {
    if (Math.abs(a[1] - b[1]) < 1) return flat(a, b);
    return flat(a, [13.5, a[1], 14]) + Math.abs(a[1] - b[1]) / 4 * 11 + flat([13.5, b[1], 14], b);
  };
  const stops = [
    ['B3 control room', [31.6, -12, 21.4]], ['B3 hidden elevator', [9, -12, 22.6]], ['B1 north wall', [9, -4, 22.6]],
    ["3F Victoria's office", [5, 8, 5]],
    ['transmitter B1', [11.4, -4, 14.2]], ['transmitter 1F', [22.5, 0, 9.2]], ['transmitter 2F', [20.55, 4, 14.8]], ['transmitter 3F', [11.4, 8, 22.6]],
    ['cleanup 3F', [12, 8, 11]], ['cleanup 2F', [12, 4, 12]], ['bin 2F', [0.55, 4, 16.1]], ['cleanup 1F', [12, 0, 11.5]], ['bin 1F', [11.8, 0, 12.45]], ['cleanup B1', [12, -4, 11.5]], ['bin B1', [22.9, -4, 11.4]],
    ['scrap B1', [8, -4, 11.6]], ['scrap 1F a', [6, 0, 15]], ['scrap 1F b', [17, 0, 8.2]], ['scrap 2F a', [1.2, 4, 5.2]], ['scrap 2F b', [19.5, 4, 17.2]], ['scrap 2F c', [9.2, 4, 20]], ['scrap 3F a', [17, 8, 7]], ['scrap 3F b', [20, 8, 16]],
    ['Deb 3F', [19.5, 8, 18.5]], ['Brad 2F', [5.5, 4, 13.2]], ['Olu 2F', [20.5, 4, 3]], ['Hank 1F', [18, 0, 5]], ['Rhonda 1F', [6, 0, 18.5]], ['Stan B1', [2, -4, 22.4]], ['elevator', [16.5, -4, 12.2]],
    ['roof -> chase start 3F', [16.5, 8, 11.6]], ['chase: catch her (loading dock)', [32, 0, 16]],
    ['escort: break room', [6.5, 0, 18.6]], ['escort: front doors', [19, 0, 1]], ['escort: police line', [17, 0, -6]],
  ];
  let total = 0;
  for (let i = 1; i < stops.length; i++) {
    const [from, a] = stops[i - 1];
    const [to, b] = stops[i];
    // (The hidden elevator ride itself isn't walking.)
    const d = from === 'B3 hidden elevator' ? 0 : walk(a, b);
    total += d;
    console.log(`[report] route ${from} -> ${to}: ${d.toFixed(0)} m`);
  }
  console.log(`[report] routes total ${total.toFixed(0)} m`);
  for (const [name, p] of stops.filter(([n]) => n.startsWith('scrap') || n.startsWith('transmitter'))) {
    const inside = collision.pointInside(new THREE.Vector3(p[0], p[1] + 0.1, p[2]));
    if (inside) console.log(`[report] ${name} at ${p.join(',')} is INSIDE something`);
  }
}
// ?finale=news: just the ending's news bulletin and credits (testing).
if (params.get('finale') === 'news') chapter.ending.newsAndCredits();
// ?npcat=Name,x,y,z[,yawDegrees]: put a coworker somewhere, facing that way
// (0 = +z) (testing).
// (Repeat it to place several people.)
for (const npcAt of params.getAll('npcat').map((v) => v.split(','))) {
  const npc = cast.all.find((n) => n.name === npcAt[0]);
  if (npc) {
    npc.pos.set(Number(npcAt[1]), Number(npcAt[2]), Number(npcAt[3]));
    npc.home.copy(npc.pos);
    npc.path = null;
    if (npcAt[4] !== undefined) npc.yaw = THREE.MathUtils.degToRad(Number(npcAt[4]));
    // ?npcfreeze: they stay put (to look at a pose).
    if (params.has('npcfreeze')) npc.frozen = true;
  }
}
// ?crowd=N,x,y,z: put N coworkers on exactly the same spot (testing that
// they push apart).
const crowd = params.get('crowd')?.split(',').map(Number);
if (crowd) {
  for (const npc of cast.all.filter((n) => !n.seated).slice(0, crowd[0])) {
    npc.pos.set(crowd[1], crowd[2], crowd[3]);
    npc.home.copy(npc.pos);
    npc.path = null;
  }
}
// ?car=1: start with the (working) elevator car on that floor (testing).
if (params.has('car') && !world.elevator.jammed) {
  const e = world.elevator;
  e.current = e.target = Number(params.get('car'));
  e.carY = e.floors[e.current];
  e.syncCar();
}
// ?binat=N,x,y,z: put biohazard bin N somewhere (testing).
const binAt = params.get('binat')?.split(',').map(Number);
if (binAt) chapter.hauler.place(chapter.hauler.bins[binAt[0]], binAt[1], binAt[2], binAt[3]);
// ?secretto=N: send the hidden elevator to floor N (0 = B3, 1 = B1) after
// ?sim (testing).
// ?callto=N: send the (working) elevator to floor N at load (0 = B1).
if (params.has('callto')) world.elevator.request(Number(params.get('callto')));
// ?leave=N: only N infected left (?stage=CURE) or N patches of goob
// (?stage=CLEANUP), the furthest ones (testing the "nearest one left" hints).
if (params.has('leave')) {
  const n = Number(params.get('leave'));
  const far = (p) => -Math.hypot(p.x - player.pos.x, p.z - player.pos.z) - Math.abs(p.y - player.pos.y) * 6;
  if (chapter.state === 'CURE') {
    const infected = chapter.patients.filter((q) => q.infected).sort((a, b) => far(a.pos) - far(b.pos));
    for (const q of infected.slice(n)) q.cure([]);
  }
  if (chapter.state === 'CLEANUP') {
    const blobs = [...goob.blobs.values()].sort((a, b) => far(a.node.pos) - far(b.node.pos));
    for (const b of blobs.slice(n)) goob.blobs.delete(b.node.id);
  }
}
// ?grab=N: start pushing biohazard bin N (with ?stage=SECURE).
if (params.has('grab') && chapter.state === 'SECURE') chapter.hauler.grab(chapter.hauler.bins[Number(params.get('grab'))]);
if (params.has('shot')) {
  state = 'playing';
  showScreen(null);
} else {
  goToTitle();
}
// ?filecheck: is every file resting on something, and not buried in furniture?
if (params.has('filecheck')) {
  for (const { file } of chapter.files) {
    const { x, y, z } = file.at;
    const ground = collision.groundAt(x, z, y + 0.3, 0.02, 0.6);
    const buried = collision.pointInside(new THREE.Vector3(x, y + 0.02, z));
    console.log(`[report] file ${file.id}: rests on ${ground.toFixed(2)} (placed at ${y}), ${buried ? 'BURIED' : 'clear'}`);
  }
  // (And the hidden vacuum upgrades.)
  for (const u of [...chapter.upgrades, ...chapter.ch2.extras]) {
    const ground = collision.groundAt(u.x, u.z, u.y + 0.3, 0.02, 0.6);
    const buried = collision.pointInside(new THREE.Vector3(u.x, u.y + 0.1, u.z));
    console.log(`[report] upgrade ${u.kind}: rests on ${ground.toFixed(2)} (placed at ${u.y}), ${buried ? 'BURIED' : 'clear'} in ${world.locationAt(u)}`);
  }
}
if (params.has('goobspots')) {
  const positions = goobGraph.nodes.flatMap((n) => [n.pos.x, n.pos.y + 0.1, n.pos.z]);
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  scene.add(new THREE.Points(geometry, new THREE.PointsMaterial({ color: 0xff40ff, size: 0.15 })));
  // Count connected groups: goob can only spread within a group.
  const seen = new Set();
  const groups = [];
  for (const start of goobGraph.nodes) {
    if (seen.has(start)) continue;
    const group = [];
    const queue = [start];
    seen.add(start);
    while (queue.length) {
      const n = queue.pop();
      group.push(n);
      for (const m of n.links) if (!seen.has(m)) { seen.add(m); queue.push(m); }
    }
    groups.push(group);
  }
  groups.sort((a, b) => b.length - a.length);
  console.log(`[goobspots] ${goobGraph.nodes.length} spots in ${groups.length} connected groups: ${groups.map((g) => g.length).join(', ')}`);
  const doorLinks = goobGraph.nodes.reduce((sum, n) => sum + n.doorsTo.size, 0) / 2;
  const clearances = goobGraph.nodes.map((n) => n.clearance).sort((a, b) => a - b);
  console.log(`[goobspots] ${doorLinks} links pass through doors; spot clearance min ${clearances[0].toFixed(2)} m, median ${clearances[clearances.length >> 1].toFixed(2)} m`);
  const nav = new Navigation(goobGraph);
  const route = nav.path(nav.nearest(new THREE.Vector3(8.15, 4, 10.7)), nav.nearest(new THREE.Vector3(30, 0, 20.5)), true);
  console.log(`[goobspots] walking route (doors open) from your desk to the freezer door: ${route ? `${route.length} steps via ${route.filter((p) => p.y > 0.3 && p.y < 3.7).length} on the stairs` : 'NONE'}`);
  const probe = params.get('goobspots').split(',').map(Number);
  if (probe.length === 3) {
    for (const n of goobGraph.nodes.filter((m) => m.pos.distanceTo(new THREE.Vector3(...probe)) < 2.5)) {
      console.log(`[goobspots] spot ${n.kind} (${n.pos.x.toFixed(2)}, ${n.pos.y.toFixed(1)}, ${n.pos.z.toFixed(2)}) links: ${n.links.map((m) => `(${m.pos.x.toFixed(1)},${m.pos.z.toFixed(1)})`).join(' ')}`);
    }
  }
  for (const g of groups.slice(1)) console.log(`[goobspots] separate group at ${g.slice(0, 3).map((n) => `${n.kind}(${n.pos.x.toFixed(1)},${n.pos.y.toFixed(1)},${n.pos.z.toFixed(1)})`).join(' ')}`);
}

// ---------- Loop ----------
function resize() {
  gfx.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  viewmodel.setAspect(camera.aspect);
}
window.addEventListener('resize', resize);
resize();

const clock = new THREE.Clock();
let fps = 0;

// ?sim=seconds fast-forwards the game at load (for testing story flow).
// ?press=KeyE&after=2 then presses a key and fast-forwards some more.
async function simulate(seconds) {
  for (let t = 0; t < seconds; t += 1 / 30) {
    scene.updateMatrixWorld(); // normally done by render; raycasts need it
    step(1 / 30);
    input.endFrame();
    await null; // let story sequences (async/await) advance
  }
}

// ?keys=KeyE:0,KeyW:2 taps E, then holds W for 2 seconds (after ?sim).
async function runStartupSimulation() {
  await simulate(Number(params.get('sim')) || 0);
  // ?escortdone: finish the escort right away (testing what comes after it).
  if (params.has('escortdone') && chapter.state === 'C2_ESCORT') chapter.ch2.part2.finalRun.finish();
  for (const step of (params.get('keys') ?? '').split(',').filter(Boolean)) {
    const [code, seconds] = step.split(':');
    // Mouse buttons (Mouse0) are pressed directly; keys go through real events.
    const mouse = code.startsWith('Mouse');
    if (mouse) {
      input.keys.add(code);
      input.pressed.add(code);
    } else {
      window.dispatchEvent(new KeyboardEvent('keydown', { code }));
    }
    await simulate(Math.max(1 / 30, Number(seconds) || 0));
    if (mouse) input.keys.delete(code);
    else window.dispatchEvent(new KeyboardEvent('keyup', { code }));
    await simulate(1 / 30);
  }
  if (params.has('secretto')) world.secretElevator.request(Number(params.get('secretto')));
  if (params.has('gantryto')) world.gantryElevator.request(Number(params.get('gantryto')));
  // ?elevatorto=3,2:1.5 presses 3, then 2 after 1.5 s more (logging each stop).
  if (params.has('elevatorto')) {
    const e = world.elevator;
    let at = e.current;
    const watch = () => {
      if (e.current !== at && e.phase === 'opening') console.log(`[report] elevator stopped at ${e.def.floorNames[(at = e.current)]}`);
    };
    for (const press of params.get('elevatorto').split(',')) {
      const [floor, wait] = press.split(':');
      for (let t = 0; t < (Number(wait) || 0); t += 1 / 30) {
        await simulate(1 / 30);
        watch();
      }
      e.request(Number(floor));
      console.log(`[report] pressed ${e.def.floorNames[Number(floor)]} (car at y ${e.carY.toFixed(2)}, lit ${[...e.stops].map((i) => e.def.floorNames[i])})`);
    }
    for (let t = 0; t < (Number(params.get('after')) || 0); t += 1 / 30) {
      await simulate(1 / 30);
      watch();
    }
    params.delete('after');
  }
  await simulate(Number(params.get('after')) || 0);
  if (perfTotals) {
    const rows = Object.entries(perfTotals).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${(v / perfFrames).toFixed(2)}`);
    console.log(`[report] perf ms per frame over ${perfFrames}: ${rows.join(', ')}`);
    scene.updateMatrixWorld();
    showStaticFor(camera.position);
    gfx.render();
    const t = performance.now();
    for (let i = 0; i < 20; i++) gfx.render();
    const ms = (performance.now() - t) / 20;
    // (Count one whole frame: every pass, not just the last.)
    gfx.renderer.info.autoReset = false;
    gfx.renderer.info.reset();
    gfx.render();
    gfx.renderer.info.autoReset = true;
    const info = gfx.renderer.info.render;
    // Where the triangles are: by geometry type, and the biggest single meshes.
    const byType = {};
    const big = [];
    scene.traverseVisible((m) => {
      if (!m.isMesh || !m.geometry) return;
      const g = m.geometry;
      const tris = (g.index ? g.index.count : g.attributes.position.count) / 3 * (m.isInstancedMesh ? m.count : 1);
      const key = g.type;
      byType[key] = (byType[key] ?? 0) + tris;
      if (!g.boundingBox) g.computeBoundingBox();
      const bb = g.boundingBox;
      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      big.push([`${m.name || m.parent?.name || mat?.name || mat?.type}:${g.type} y ${bb.min.y.toFixed(0)}..${bb.max.y.toFixed(0)} x ${bb.min.x.toFixed(0)}..${bb.max.x.toFixed(0)}${m.castShadow ? ' shadow' : ''}`, tris]);
    });
    const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ');
    console.log(`[report] perf triangles by geometry: ${top(byType)}`);
    let personMeshes = 0;
    let shownPeople = 0;
    for (const n of cast.all) {
      if (!n.person.root.visible) continue;
      shownPeople++;
      n.person.root.traverseVisible((o) => { if (o.isMesh) personMeshes++; });
    }
    console.log(`[report] perf people: ${shownPeople} shown, ${personMeshes} meshes (${(personMeshes / Math.max(1, shownPeople)).toFixed(0)} each)`);
    console.log(`[report] perf biggest meshes: ${big.sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ')}`);
    console.log(`[report] perf render ${ms.toFixed(1)} ms (software, ${qualityName()}), ${info.calls} draw calls, ${info.triangles} triangles, ${scene.children.length} scene children, lights ${scene.getObjectsByProperty('isLight', true).length}`);
  }
  // ?finish2=N: start chapter 2's ending and run N seconds of it (testing;
  // with ?stage=C2_LEAVE). ?badges: as if all five badges were found.
  if (params.has('finish2')) {
    if (params.has('badges')) chapter.ch2.setExtras(chapter.ch2.extras.map((e) => e.kind === 'badge'));
    chapter.ch2.finish();
    await simulate(Number(params.get('finish2')) || 3);
  }
  if (params.has('report')) {
    const npc = cast.all.find((n) => n.name === params.get('report'));
    const open = world.doors.filter((d) => d.isOpen).map((d) => d.label);
    console.log(`[report] open doors: ${open.join(', ') || 'none'}; suit ${Math.ceil(player.suit)}%; you at ${player.pos.x.toFixed(2)}, ${player.pos.y.toFixed(2)}, ${player.pos.z.toFixed(2)} (${world.locationAt(player.pos)})`);
    const bins = chapter.hauler.bins.map((b, i) => `${i}: ${b.group.position.x.toFixed(1)},${b.group.position.y.toFixed(1)},${b.group.position.z.toFixed(1)}${b.loaded ? ' loaded' : ''}`).join(', ');
    console.log(`[report] bins ${bins}; elevator car at y ${world.elevator.carY.toFixed(2)} ${world.elevator.phase}`);
    const byFloor = {};
    for (const blob of goob.blobs.values()) {
      const id = chapter.areaOf(blob.node);
      byFloor[id] = Math.round(((byFloor[id] ?? 0) + blob.volume) * 10) / 10;
    }
    console.log(`[report] goob volume by area: ${JSON.stringify(byFloor)}`);
    console.log(`[report] elevator music level ${world.musicLevelAt(player.pos).toFixed(2)}`);
    if (chapter.chapter === 2) {
      const gs = chapter.ch2.guards.filter((g) => g.active).map((g) => `${g.name}${g.soaked ? ' (soaked' + (g.curedNow ? ', cured' : '') + ')' : ''} at ${g.pos.x.toFixed(1)},${g.pos.z.toFixed(1)}${g.stagger > 0 ? ' staggered' : ''}${g.out > 0 ? ' out' : ''}`);
      console.log(`[report] guards: ${gs.join('; ') || 'none'}`);
      console.log(`[report] extras: ${chapter.ch2.extras.map((e) => `${e.kind}${e.taken ? ' taken' : ''}${e.shownNow ? '' : ' hidden'}`).join(', ')}; quiet ${!!player.quiet}; strength ${antidote.strength}`);
    }
    const outside = {};
    for (const blob of goob.blobs.values()) {
      if (chapter.areaOf(blob.node) !== 'Outside') continue;
      const id = world.roomAt(blob.node.pos)?.id ?? '?';
      outside[id] = (outside[id] ?? 0) + 1;
    }
    console.log(`[report] outside goob by room: ${JSON.stringify(outside)}`);
    const walking = cast.all.filter((n) => n.mode === 'returning');
    console.log(`[report] cured: ${cast.all.filter((n) => n.cured).length}, still walking home: ${walking.map((n) => `${n.name} (${n.pos.x.toFixed(1)}, ${n.pos.y.toFixed(1)}, ${n.pos.z.toFixed(1)})`).join(', ') || 'none'}`);
    // The closest two people standing on the same floor (should never overlap).
    let closest = null;
    for (const a of cast.all) for (const b of cast.all) {
      if (a === b || Math.abs(a.pos.y - b.pos.y) > 1 || (a.seated && b.seated)) continue;
      const d = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
      if (!closest || d < closest.d) closest = { d, a: a.name, b: b.name };
    }
    console.log(`[report] everyone: ${cast.all.map((n) => `${n.name}@${n.pos.x.toFixed(2)},${n.pos.z.toFixed(2)}`).join(' ')}`);
    if (closestEver) console.log(`[report] closest anyone walking ever got to someone: ${closestEver.a} and ${closestEver.b}, ${closestEver.d.toFixed(2)} m at t ${closestEver.t.toFixed(1)}s (${closestEver.at}; waiting for ${closestEver.wait})`);
    if (closest) console.log(`[report] closest two people: ${closest.a} and ${closest.b}, ${closest.d.toFixed(2)} m apart`);
    if (chapter.ch2.part2.boss.root.visible) console.log(`[report] boss armor ${chapter.ch2.part2.boss.armor}, distance ${Math.hypot(chapter.ch2.part2.boss.pos.x - player.pos.x, chapter.ch2.part2.boss.pos.z - player.pos.z).toFixed(1)} m, game time ${gameTime.toFixed(0)}s`);
    const fr = chapter.ch2.part2.finalRun;
    if (fr.followers && chapter.state === 'C2_ESCORT') console.log(`[report] escort: ${fr.followers.map((n) => `${n.name}${n.safe ? ' SAFE' : n.infected ? ' INFECTED' : ''}@${n.pos.x.toFixed(1)},${n.pos.z.toFixed(1)}`).join(' ')}`);
    if (chapter.ch2.part2.active) console.log(`[report] part 2: ${JSON.stringify(chapter.ch2.part2.snapshot())}; roof locked ${!!world.elevator.floorLocks}`);
    const p2 = chapter.ch2.part2;
    if (p2.blob.active) console.log(`[report] blob: ${p2.blob.volume.toFixed(1)} L at ${p2.blob.pos.x.toFixed(1)},${p2.blob.pos.z.toFixed(1)}; tank ${vacuum.tank.toFixed(1)}`);
    if (p2.hostages.active) console.log(`[report] hostages: ${p2.hostages.list.map((h) => `${h.name}${h.freed ? ' FREE' : ''}`).join(', ')}`);
    const ld = chapter.ch2.lockdown;
    if (ld.active || ld.done) console.log(`[report] lockdown: done ${ld.done}; breakers ${ld.switches.map((s) => (s.on ? 1 : 0)).join('')}; elevator ${world.elevator.lockedMessage ? 'dead' : 'on'} at ${world.elevator.current} ${world.elevator.phase}; kim ${ld.kim.root.visible ? `${ld.kim.root.position.x.toFixed(1)},${ld.kim.root.position.y.toFixed(1)},${ld.kim.root.position.z.toFixed(1)}` : 'hidden'}; defend ${ld.progress?.toFixed(1)}/${ld.needed}; guards ${p2.guards.filter((g) => g.active).map((g) => `${g.name}:${g.brain.state}@${g.pos.x.toFixed(1)},${g.pos.y},${g.pos.z.toFixed(1)}`).join(" ")}; threats ${(ld.threats ?? []).map((n) => `${n.name}${n.infected ? '' : ' cured'}`).join(' ')}`);
    const wing = chapter.ch2.wing;
    if (wing.active) console.log(`[report] wing: ${JSON.stringify(wing.snapshot())}; cameras ${wing.cameras.map((c) => `${c.on ? 'on' : 'off'}:${c.suspicion.toFixed(2)}`).join(' ')}; ${wing.prisoners.map((q) => `${q.name}${q.npc.infected ? ' INFECTED' : q.freed ? ' freed' : ''}@${q.npc.pos.x.toFixed(1)},${q.npc.pos.z.toFixed(1)}`).join(' ')}; in lobby ${chapter.ch2.inLobby}/${chapter.ch2.everyone.length}`);
    const launch = chapter.ch2.part2.launch;
    if (launch.active) console.log(`[report] launch: pods ${launch.pods.map((q) => `${q.name}:${q.state}@${chapter.ch2.cast.all.find((n) => n.name === q.name)?.pos.x.toFixed(1)},${chapter.ch2.cast.all.find((n) => n.name === q.name)?.pos.z.toFixed(1)}`).join(' ')}; code ${launch.digitsText}; final ${launch.final.active ? `armor ${launch.final.armor}, T-${launch.liftoff?.toFixed(0)}` : 'off'}; car ${chapter.yourCar.car.pos.x.toFixed(1)},${chapter.yourCar.car.pos.z.toFixed(1)}`);
    console.log(`[report] stage ${chapter.state}; files ${chapter.filesFound}/${chapter.files.length}; reading ${reader.active}; dialogue ${dialogue.active}; screen ${state}`);
    if (npc?.path) console.log(`[report] ${npc.name} path ${npc.pathIndex}/${npc.path.length} next ${JSON.stringify(npc.path[npc.pathIndex])} frozen ${npc.frozen} waitingFor ${npc.yieldingTo?.name ?? '-'} stuck ${npc.stuckFor?.toFixed(1)}`);
    if (npc) console.log(`[report] ${npc.name} at ${npc.pos.x.toFixed(1)}, ${npc.pos.y.toFixed(1)}, ${npc.pos.z.toFixed(1)} (${npc.brain?.state ?? npc.mode})`);
  }
  // ?click=id1,id2 clicks buttons by id (for testing menus).
  for (const id of (params.get('click') ?? '').split(',').filter(Boolean)) {
    // Click the button itself, like a player would.
    // (Title buttons are still disabled while it's loading.)
    const button = document.querySelector(`button#${id}`);
    if (button) button.disabled = false;
    button?.click();
    console.log(`[click] ${id} -> state ${state}, visible screen: ${Object.keys(screens).find((k) => !screens[k].hidden) ?? 'none'}`);
    await simulate(0.2);
  }
  if (params.has('click') && params.has('report')) {
    console.log(`[report] after clicks, you at ${player.pos.x.toFixed(2)}, ${player.pos.y.toFixed(2)}, ${player.pos.z.toFixed(2)}; hidden elevator at y ${world.secretElevator.carY}, ${world.secretElevator.phase}, doors ${world.secretElevator.open.map((o) => o.toFixed(1))}`);
    console.log(`[report] after clicks, open doors: ${world.doors.filter((d) => d.isOpen).map((d) => d.label).join(', ') || 'none'}`);
  }
}

// Compile the shaders up front, so the first frames of play don't stutter.
await loadStep(0.94, 'Warming up…');
gfx.renderer.compile(scene, camera);
await loadStep(1, 'Ready');

runStartupSimulation().then(() => {
  // Everything's built and the first frame is about to draw: the title
  // menu can be used now (see [data-loading] in style.css).
  screens.title.removeAttribute('data-loading');
  document.getElementById('loading').hidden = true;
  for (const b of screens.title.querySelectorAll('.menu button')) b.disabled = false;
  updateTitleExtras();
  clock.getDelta();
  // ?film: no running loop; a script steps the game one frame at a time
  // (steady 30 fps however slow drawing is) and gets each frame as a JPEG.
  // For recording footage, e.g. the trailers.
  if (params.has('film')) {
    window.goobFilm = {
      frame(dt = 1 / 30, quality = 0.9) {
        if (state === 'playing') tickRun(dt);
        step(dt);
        showStaticFor(camera.position);
        gfx.render();
        input.endFrame();
        return canvas.toDataURL('image/jpeg', quality);
      },
    };
    return;
  }
  gfx.renderer.setAnimationLoop(() => {
    const dt = clock.getDelta();
    // The speedrun timer counts real time while playing (pauses don't).
    if (state === 'playing') tickRun(Math.min(dt, 1));
    showTimer();
    step(Math.min(dt, 0.05));
    watchFrameRate(dt);
    showStaticFor(camera.position);
    gfx.render();
    photo.capture(gfx.renderer.domElement);
    input.endFrame();
  });
});

function showTimer() {
  const on = settings.timer && (state === 'playing' || state === 'paused');
  timerEl.hidden = !on;
  if (!on) return;
  const text = formatTime(run.time);
  if (text !== timerShown) timerEl.textContent = timerShown = text;
  timerEl.classList.toggle('unranked', !run.valid);
}

// Skip drawing what you can't see from where the camera is: the basements
// from above (see showStaticAround), and people on other floors or far away.
// (Only their bodies: person.root.visible still says who's "there".) Photo
// mode's camera can go anywhere: everything shows.
const DRAW_PEOPLE_WITHIN = 45; // meters
function showStaticFor(pos) {
  const people = [...cast.all, ...chapter.ch2.wing.prisoners.map((q) => q.npc)];
  if (photo.active || params.has('allfloors')) {
    for (const m of world.staticMeshes) m.visible = true;
    for (const n of people) n.person.body.visible = true;
    return;
  }
  const room = world.roomAt(pos);
  const shaft = !room || room.id.startsWith('stair');
  const outside = !!room?.outdoor;
  showStaticAround(world.staticMeshes, pos.y, { shaft });
  const band = world.floorIndexAt(pos.y);
  for (const n of people) {
    const p = n.pos;
    let on = Math.hypot(p.x - pos.x, p.z - pos.z) < DRAW_PEOPLE_WITHIN;
    if (on) {
      const theirs = world.floorIndexAt(p.y + 1);
      // Another floor: only through the stairwell or the elevator, or from
      // outside (through the windows), one floor up or down.
      if (theirs !== band) on = (shaft || outside) && Math.abs(theirs - band) <= (outside ? 3 : 1);
    }
    n.person.body.visible = on;
  }
}

// How much room echo where you are (see setReverb): stairwells ring, B3
// and the big concrete spaces echo, carpeted offices and outdoors hardly.
function reverbFor(room) {
  if (!room || room.outdoor) return 0.03;
  if (room.id.startsWith('stair')) return 0.6;
  if (room.floorId === 'B3' || ['dock', 'hangar', 'depot', 'vats', 'freezer', 'pad'].includes(room.id)) return 0.42;
  if (room.floor === 'tile') return 0.28;
  if (room.floor === 'concrete' || room.floor === 'freezerFloor' || room.floor === 'linoleum') return 0.18;
  return 0.06;
}

// Loops follow what's happening; footsteps follow the walk bob; infected moan
// every so often (more often while chasing).
function updateAudio(dt) {
  const room = world.roomAt(player.pos);
  const outside = !room || room.outdoor;
  setListener(camera.position.x, camera.position.y, camera.position.z, player.yaw);
  setLoops({
    hum: chapter.outbreak ? 0.6 : 1,
    engine: chapter.yourCar.car.driver ? 1 : 0,
    vacuum: vacuum.sucking ? 1 : 0,
    spray: antidote.spraying ? 1 : 0,
    breath: player.suited ? 1 : 0,
    wind: outside ? 1 : 0,
  });
  setVacuum({ on: vacuum.sucking, load: vacuum.load, fill: vacuum.tank / vacuum.capacity });
  // Elevator music, fading in and out as you step in and out of a car.
  setMusic(world.musicLevelAt(player.pos));
  updateAmbience(dt, { outside, outbreak: chapter.outbreak || chapter.chapter === 2 });
  bubbleNearbyGoob(dt);
  setReverb(reverbFor(room));
  const stepIndex = Math.floor(player.bob / Math.PI);
  if (stepIndex !== lastStep && player.grounded) sfx.step(player.pos, room?.floor ?? 'concrete');
  lastStep = stepIndex;
  for (const npc of cast.all) {
    if (!npc.infected) continue;
    npc.moanIn = (npc.moanIn ?? Math.random() * 6) - dt;
    if (npc.moanIn > 0) continue;
    const chasing = npc.brain?.state === 'chase';
    npc.moanIn = chasing ? 2.5 + Math.random() * 2.5 : 6 + Math.random() * 7;
    sfx.moan(npc.pos, 0.8 + (npc.name.charCodeAt(0) % 5) * 0.1, chasing);
  }
}

// Goob close by bubbles quietly: every so often, a pop from one of the
// blobs within a few meters (bigger blobs more often).
function bubbleNearbyGoob(dt) {
  bubbleIn -= dt;
  if (bubbleIn > 0) return;
  bubbleIn = 0.25;
  const near = [];
  for (const blob of goob.blobs.values()) {
    const p = blob.node.pos;
    if (Math.abs(p.y - player.pos.y) < 2.5 && Math.hypot(p.x - player.pos.x, p.z - player.pos.z) < 7) near.push(blob);
  }
  if (!near.length) return;
  const blob = near[Math.floor(Math.random() * near.length)];
  if (Math.random() < 0.25 + 0.12 * blob.volume) sfx.bubble(blob.node.pos);
}

function timed(name, fn) {
  if (!perfTotals) return fn();
  const t = performance.now();
  const result = fn();
  perfTotals[name] = (perfTotals[name] ?? 0) + performance.now() - t;
  return result;
}

function step(dt) {
  if (perfTotals) perfFrames++;
  // ?aimboss: keep the camera on the chapter 2 boss (testing the fight).
  const boss = chapter.ch2.part2.boss;
  if (params.has('aimboss') && boss.active) player.lookTarget = { x: boss.pos.x, y: boss.pos.y + 1.4, z: boss.pos.z };
  const finalBoss = chapter.ch2.part2.launch.final;
  if (params.has('aimboss') && finalBoss.active) player.lookTarget = { x: finalBoss.pos.x, y: finalBoss.pos.y + 2, z: finalBoss.pos.z };
  // ?aimvictoria: keep the camera on Victoria (testing the chase); ?holdshift: run.
  // ?autochase: steer along the nav graph toward Victoria (testing the chase;
  // hold W with ?keys).
  if (params.has('autochase') && chapter.state === 'C2_CHASE') {
    autoChaseIn -= dt;
    if (autoChaseIn <= 0) {
      autoChaseIn = 0.25;
      const nav = new Navigation(goobGraph);
      const route = nav.path(nav.nearest(player.pos), nav.nearest(chapter.victoria.pos), true) ?? [];
      const next = route.find((p) => Math.hypot(p.x - player.pos.x, p.z - player.pos.z) > 1.2) ?? chapter.victoria.pos;
      player.lookTarget = { x: next.x, y: next.y + 1.5, z: next.z };
    }
  }
  // ?aimguard=Voss: keep the camera on that guard, or coworker (testing).
  const aimName = params.get('aimguard');
  const aimGuard = aimName && (chapter.ch2.guards.find((g) => g.active && g.name.endsWith(aimName)) ?? cast.all.find((n) => n.name === aimName));
  if (aimGuard && !dialogue.active) player.lookTarget = { x: aimGuard.pos.x, y: aimGuard.pos.y + 1.3, z: aimGuard.pos.z };
  // ?aimletter: look at chapter 2's envelope (testing).
  if (params.has('aimletter') && chapter.ch2.letterProp.visible) player.lookTarget = chapter.ch2.letterProp.position.clone();
  if (params.has('holdshift')) input.keys.add('ShiftLeft');
  // ?report: the closest any two people walking about ever got (testing).
  if (params.has('report')) {
    for (const a of cast.all) for (const b of cast.all) {
      if (a === b || !a.path || !a.person.root.visible || !b.person.root.visible || Math.abs(a.pos.y - b.pos.y) > 1 || (a.seated && b.seated)) continue;
      const d = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
      if (d < (closestEver?.d ?? Infinity)) closestEver = { d, a: a.name, b: b.name, t: gameTime, at: `${a.pos.x.toFixed(1)},${a.pos.z.toFixed(1)} / ${b.pos.x.toFixed(1)},${b.pos.z.toFixed(1)}`, wait: `${a.yieldingTo?.name ?? '-'} / ${b.yieldingTo?.name ?? '-'}` };
    }
  }
  const active = input.locked || freePlay();
  touch.setVisible(state === 'playing' && !photo.active);
  // Decided once per frame so the key that closes a dialogue can't also jump or interact.
  const controlling = active && !chapter.inputLocked;

  if (active && input.wasPressed('Backquote')) debug = !debug;
  if (active && debug && input.wasPressed('KeyN')) {
    player.noclip = !player.noclip;
    hud.toast(player.noclip ? 'Noclip on' : 'Noclip off', 1.5);
  }
  if (active && debug && input.wasPressed('KeyV')) {
    const names = Object.keys(QUALITY_PRESETS);
    const next = names[(names.indexOf(qualityName()) + 1) % names.length];
    gfx.applyPreset(QUALITY_PRESETS[next]);
    world.lights.setCount(QUALITY_PRESETS[next].lights);
    world.setShadows(QUALITY_PRESETS[next].shadows, gfx.renderer);
    setContactShadowStrength(QUALITY_PRESETS[next].contactShadows);
    materials.regenerate(QUALITY_PRESETS[next]);
    hud.toast(`Debug: ${QUALITY_PRESETS[next].label} graphics (until the next settings change)`, 1.5);
  }
  if (active && debug && input.wasPressed('KeyG')) {
    goob.collected += goob.remaining;
    goob.blobs.clear();
    hud.toast('Debug: all goob removed', 1.5);
  }
  if (active && debug && input.wasPressed('KeyK')) {
    // (Not the bosses, and not anyone still locked in an isolation cell.)
    const wing = chapter.ch2.wing;
    const lockedIn = (n) => !wing.progress?.released && wing.prisoners.some((q) => q.npc === n);
    const infected = [...cast.all, ...chapter.ch2.targets].filter((n) => n.infected && n.person?.root.visible !== false && n !== chapter.ch2.part2.boss && n !== chapter.ch2.part2.launch.final && !lockedIn(n));
    for (const npc of infected) chapter.cureNpc(npc);
    hud.toast(infected.length ? `Debug: cured ${infected.length}` : 'Debug: nobody to cure', 1.5);
  }
  // T: god mode (no suit damage; guards and cameras never catch you).
  if (active && debug && input.wasPressed('KeyT')) {
    chapter.god = !chapter.god;
    if (chapter.god) player.suit = 100;
    hud.toast(chapter.god ? 'Debug: god mode ON' : 'Debug: god mode off', 1.5);
  }
  // U: patch the suit to 100% and empty the vacuum tank.
  if (active && debug && input.wasPressed('KeyU')) {
    player.suit = 100;
    vacuum.empty();
    hud.toast('Debug: suit 100%, tank empty', 1.5);
  }
  // ] and [: the next or previous chapter 2 stage.
  if (active && debug && (input.wasPressed('BracketRight') || input.wasPressed('BracketLeft')) && chapter.chapter === 2) {
    const next = input.wasPressed('BracketRight');
    const target = chapter2Stage(chapter.state, next ? 1 : -1);
    if (target) {
      chapter.skipTo(target);
      hud.toast(`Debug: ${target}`, 1.5);
    }
  }
  if (active && debug && input.wasPressed('KeyI')) {
    vacuum.infinite = !vacuum.infinite;
    if (vacuum.infinite) vacuum.empty();
    hud.toast(vacuum.infinite ? 'Debug: infinite vacuum tank' : 'Debug: normal vacuum tank', 1.5);
  }
  if (active && debug && input.wasPressed('KeyH')) {
    const p2 = chapter.ch2.part2;
    if (p2.boss.active) {
      p2.boss.stun();
      p2.cured(p2.boss);
    } else if (p2.launch.final.active) {
      p2.launch.final.stun();
      p2.launch.cured(p2.launch.final);
    } else if (p2.blob.active) {
      p2.blob.volume = 0;
      hud.toast('Debug: Batch 8 vacuumed up', 1.5);
    }
  }
  if (active && debug && input.wasPressed('KeyP') && chapter.outbreak) {
    chapter.saveCheckpoint();
    hud.toast('Debug: checkpoint saved', 1.5);
  }
  if (active && debug && input.wasPressed('KeyL')) {
    for (const f of chapter.files) f.found = true;
    updateFilesButton();
    chapter.checkInvestigation();
    hud.toast('Debug: all files found', 1.5);
  }
  // J: your files (not while reading one, or mid-conversation).
  if (state === 'playing' && active && input.wasPressed('KeyJ') && !dialogue.active) {
    if (reader.active) reader.close();
    showFiles();
  }

  // O: photo mode (the world holds still while you line up a picture).
  if (photo.active && state !== 'playing' && state !== 'paused') photo.exit();
  if (state === 'playing' && active && input.wasPressed('KeyO') && (photo.active || (controlling && !reader.active && !dialogue.active))) photo.toggle();
  if (state === 'playing' && photo.active) {
    photo.update(dt, input, active);
    setMuted(true);
    hud.update(dt);
    return;
  }

  // Reading a file pauses the world (the coworkers wait politely).
  if (state === 'playing' && reader.active) reader.update(input);

  // The world only runs while playing; menus and the pause screen freeze it.
  // The world runs at the chapter's time scale (slow motion in the spill);
  // the story, camera and screen effects run in real time.
  if (state === 'playing' && !reader.active) {
    const worldDt = dt * chapter.timeScale;
    gameTime += worldDt;
    dialogue.update(dt, input);
    timed('player', () => player.update(dt, input, controlling));
    timed('world', () => world.update(worldDt, player));
    timed('cast', () => cast.update(worldDt, player));
    // Walking into people shoves them aside (the isolation wing's four too).
    timed('pushAside', () => pushAside([...cast.all, ...chapter.ch2.wing.prisoners.map((q) => q.npc)], player, worldDt));
    timed('goob', () => goob.update(worldDt, gameTime));
    camera.updateMatrixWorld();
    // No vacuuming or spraying with your hands full of bin.
    // (Or on the steering wheel: the vacuum's put away while you drive.)
    const driving = !!chapter.yourCar.car.driver;
    const handsFree = controlling && !chapter.hauler.carrying && !driving;
    viewmodel.scene.visible = !driving;
    // (The blast also knocks out chapter 2's guards.)
    timed('vacuum', () => vacuum.update(dt, input, handsFree, camera, player, goob, [...cast.all, ...chapter.ch2.targets]));
    timed('antidote', () => antidote.update(dt, input, handsFree, camera, [...cast.all, ...chapter.ch2.targets], vacuum.nozzleWorld));
    timed('story', () => chapter.update(dt, input, controlling));
    fx.update(dt);
    updateBursts(worldDt);
    timed('audio', () => updateAudio(dt));
  }
  setMuted(state !== 'playing');
  timed('interactions', () => interactions.update(input, player, controlling));

  hud.setLocation(world.locationAt(player.pos));
  if (debug) {
    fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
    const p = player.pos;
    hud.setDebug(`${fps.toFixed(0)} fps · x ${p.x.toFixed(2)} y ${p.y.toFixed(2)} z ${p.z.toFixed(2)} · ${chapter.state}${player.noclip ? ' · noclip' : ''}${chapter.god ? ' · GOD' : ''}`);
  } else {
    hud.setDebug(null);
  }
  hud.update(dt);
}
