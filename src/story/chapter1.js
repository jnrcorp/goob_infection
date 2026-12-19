import { unlock } from '../core/achievements.js';
import { BOSS_BRIEFING, BOSS_ROUTE, CURED_LINES, DALE_CALL, DALE_THANKS } from '../npc/cast.js';
import { BUILDING } from '../world/building.js';
import { createAntidoteProp, createBins, createVacuumRack } from '../goob/bins.js';
import { VACUUM } from '../player/vacuum.js';
import { INFECTED } from '../npc/infectedBrain.js';
import { createDuctTape, createUpgrades } from '../world/pickups.js';
import { BinHauler } from './hauling.js';
import { sfx } from '../core/sound.js';
import { difficulty } from '../core/settings.js';
import { FILES, FILES_NEEDED, FLYERS, CONFRONTATION, ENDING } from './lore.js';
import { createFiles, createFlyers } from '../world/loreProps.js';
import { YourCar } from './yourCar.js';
import { Finale } from './finale.js';
import { Chapter2 } from './chapter2.js';
import { Sidekick } from './sidekick.js';

// Chapter 1 story flow:
// INTRO (at your desk) → BRIEFING → TO_LOCKERS → TO_FREEZER → SPILL → GET_VACUUM → CLEANUP
// → SECURE (wheel the bins into the freezer) → LOCK_FREEZER → DALE_CALL
// → GET_ANTIDOTE → CURE → FINALE

const BIN_COUNT = BUILDING.bins.length;
const OBJECTIVES = {
  INTRO: 'Wait at your desk (the gold CHAMP nameplate). Your manager wants a word.',
  INTRO_AWAY: 'Your manager is waiting at your desk (the gold CHAMP nameplate).',
  TO_LOCKERS: 'Suit up in the 1F locker room.',
  TO_FREEZER: 'Get the goob from the secure freezer, at the back of the 1F loading dock.',
  GET_VACUUM: 'Grab the containment vacuum on the rack beside the freezer door (1F loading dock).',
  // left: { count, where } once there's only a little goob left.
  CLEANUP: (left) => `Vacuum up all the goob on every floor. Empty the tank into yellow biohazard bins.${left ? ` Only ${left.count} ${left.count === 1 ? 'patch' : 'patches'} left. Nearest: ${left.where}.` : ''}`,
  LAST_TANK: 'Empty your tank into a biohazard bin.',
  SECURE: (loaded, next) => `Put the biohazard bins in the secure freezer at the back of the 1F loading dock (${loaded}/${BIN_COUNT}): grab one (E), push it in, and let go (Q).${next ? ` Nearest bin: ${next}.` : ''}`,
  LOCK_FREEZER: 'Close and lock the secure freezer (1F loading dock).',
  GET_ANTIDOTE: 'Get the antidote from the infirmary, next to the elevator on 1F.',
  CURE: (cured, total, next) => `Cure everyone: hold F to spray the antidote (${cured}/${total} cured).${next ? ` Nearest still infected: ${next.name}, ${next.where}.` : ''}`,
  INVESTIGATE: (found, next) => `Something's wrong at Goob Co. Find out where goob really comes from: read the files around the building (${Math.min(found, FILES_NEEDED)}/${FILES_NEEDED}).${next ? ` Nearest one you haven't read: ${next}.` : ''} Pressing 'J' shows what you've found.`,
  CONFRONT: 'Confront Victoria, the CEO, in the 3F boardroom.',
  ESCAPE: (seconds) => `LOCKDOWN! Get out of the building with the files before it seals (${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}).`,
};
const FREEZER_LOCKED = 'Hazard suit required beyond this point.';
const FREEZER_SEALED = 'Locked tight. The goob stays in there.';
const FREEZER_AREA = { x0: 31, z0: 17, x1: 36, z1: 24 };
const BRIEFING_RANGE = 2.8;
// Where goob starts out: most on 1F where it spilled, less the farther you
// get from it. { area: [spots, volume each] }. Inside it comes out of vents;
// outside it's puddles on the ground.
const OUTBREAK_SEEDS = {
  '1F': [6, 2],
  'B1': [3, 1.5],
  '2F': [3, 1.5],
  '3F': [2, 1],
  Outside: [2, 1],
};
// Top to bottom, for the HUD's by-floor breakdown.
const AREAS = ['3F', '2F', '1F', 'B1', 'Outside'];
// The only outdoor rooms you can get to during chapter 1 (every other gate is
// locked): outside goob starts here. (The launch site and its road beyond the
// yard's east gate count as Outside too.)
const REACHABLE_OUTSIDE = new Set(['lot', 'yard']);
// Hidden vacuum upgrades, for whoever goes looking (see Vacuum.upgrade).
const UPGRADES = [
  {
    kind: 'tank', x: 11.3, y: -4, z: 13.7, label: 'Fit the XL tank (holds 70 L)',
    toast: 'XL tank fitted: it holds 70 L now. Fewer trips to the bins.', // (behind the B1 server racks)
  },
  {
    kind: 'nozzle', x: 10.4, y: 8, z: 23.2, yaw: 0.4, label: 'Fit the turbo nozzle (stronger suction)',
    toast: 'Turbo nozzle fitted: stronger suction and a longer reach.', // (back of the 3F records room)
  },
];
const TAPE_REPAIR = 35;          // suit percent per roll of duct tape
// When there's only this much left to find, the objective says where the
// nearest one is.
const FEW_GOOB = 6;              // patches of goob
const FEW_INFECTED = 4;          // infected coworkers
const FEW_BINS = 2;              // bins still to load
// Normal and Hard: goob left on a floor seeps through the vents to the floor
// above or below (see updateSeep). Only from a floor with at least this much.
const SEEP_FROM = 8;             // liters
const SEEP_VOLUME = 1.5;         // liters that come out of the vent
const SEEP_FLOORS = ['B1', '1F', '2F', '3F'];
const HOSTILE_STATES = new Set(['GET_VACUUM', 'CLEANUP', 'SECURE', 'LOCK_FREEZER', 'GET_ANTIDOTE', 'CURE', 'ESCAPE', 'C2_CURE', 'C2_ISOLATION', 'C2_DEFEND', 'C2_TRANSMITTERS', 'C2_CLEANUP', 'C2_BLOB', 'C2_EVIDENCE', 'C2_HOSTAGES', 'C2_NIGHTSHIFT', 'C2_ROOF', 'C2_ESCORT', 'C2_CARGO', 'C2_CODE', 'C2_ABORT', 'C2_VALVES', 'C2_GANTRY']);
// Hard: how close (m) and how long (s) an infected has to stay against a
// cured coworker to re-infect them.
const REINFECT_RANGE = 0.8;
const REINFECT_TIME = 1.5;
const STAGES = ['TO_LOCKERS', 'TO_FREEZER', 'GET_VACUUM', 'CLEANUP', 'SECURE', 'LOCK_FREEZER', 'GET_ANTIDOTE', 'CURE', 'INVESTIGATE', 'ESCAPE', 'EPILOGUE'];
// The escape (after you expose Victoria): how many coworkers on 2F are
// re-infected (the ones nearest the stairwell door; everyone on 3F is), and
// how often the lockdown klaxon sounds.
const ESCAPE_INFECT_2F = 6;
const STAIRWELL_2F = { x: 13.5, y: 4, z: 13 };
const KLAXON_EVERY = 2.4;
// Where Victoria waits to be confronted: head of the boardroom table.
const VICTORIA_BOARDROOM = { x: 22.55, y: 8, z: 4 };

const HANK_WATCHING = [
  'Careful carrying that thing. Nice and slow.',
  "I've got the shuttle crate open. Just bring it here.",
];

export class Chapter1 {
  constructor({
    ctx, world, player, cast, hud, dialogue, reader, interactions, fx, goob, graph, vacuum, antidote, spill,
    sightIgnore, onEnd, onBreach,
  }) {
    Object.assign(this, { world, player, cast, hud, dialogue, reader, fx, goob, graph, vacuum, antidote, spill, onEnd, onBreach });
    this.outbreak = false;
    this.chapter = 1;
    this.yourCar = new YourCar({ ctx, hud });
    this.contact = new Map(); // cured coworker -> seconds an infected has been against them
    this.checkpoint = null;
    this.token = 0;
    this.time = 0;
    this.timers = [];
    this.state = 'INTRO';
    this.busy = false;
    this.freezerDoor = world.doorByLabel('freezer door');
    this.managerDoor = world.doorByLabel("manager's door");
    this.hank = cast.all.find((n) => n.name === 'Hank');
    // Marcy comes along (see sidekick.js).
    this.sidekick = new Sidekick({ ch1: this, cast, player, hud, dialogue, collision: ctx.collision });

    interactions.add({
      mesh: world.props.suit.meshes,
      label: 'Put on hazard suit',
      enabled: () => this.state === 'TO_LOCKERS' && !this.busy,
      use: () => this.suitUp(),
    });
    interactions.add({
      mesh: world.props.canister.meshes,
      label: 'Pick up the goob',
      enabled: () => this.state === 'TO_FREEZER' && !this.busy,
      use: () => this.pickUpGoob(),
    });
    this.rack = createVacuumRack(ctx, BUILDING.vacuumRack, {
      enabled: () => this.state === 'GET_VACUUM' && !this.busy,
      onUse: () => this.takeVacuum(),
    });
    const bins = createBins(ctx, BUILDING.bins, {
      label: (bin) => this.binLabel(bin),
      enabled: (bin) => this.binEnabled(bin),
      onUse: (bin) => {
        if (this.state !== 'SECURE') return this.emptyTank();
        sfx.bin(bin.group.position);
        this.hauler.grab(bin);
      },
    });
    this.hauler = new BinHauler({
      bins, player, collision: ctx.collision, sightIgnore, hud,
      onLoaded: (bin, count) => this.binLoaded(count),
    });
    this.tapes = createDuctTape(ctx, BUILDING.ductTape, {
      enabled: () => this.outbreak && !this.busy,
      onTake: (tape) => this.takeTape(tape),
    });
    this.upgrades = createUpgrades(ctx, UPGRADES, {
      enabled: () => this.chapter === 1 && this.outbreak && !this.busy,
      onTake: (item) => this.takeUpgrade(item),
    });
    this.antidoteProp = createAntidoteProp(ctx, BUILDING.antidote, {
      enabled: () => this.state === 'GET_ANTIDOTE' && !this.busy,
      onUse: () => this.takeAntidote(),
    });
    // Locking takes over the door only while it's open: a shut freezer door
    // still opens normally, so you can always get back in before it's sealed.
    this.freezerDoor.override = {
      enabled: () => this.state === 'LOCK_FREEZER' && !this.busy && this.freezerDoor.isOpen && !this.lockingFreezer,
      label: 'Close and lock the secure freezer',
      use: () => this.lockFreezer(),
    };
    antidote.onCure = (npc) => this.cureNpc(npc);
    this.victoria = cast.all.find((n) => n.name === 'Victoria');
    this.files = createFiles(ctx, FILES, {
      canRead: () => !this.busy,
      onRead: (item) => this.readFile(item),
    });
    createFlyers(ctx.scene, FLYERS);
    this.ending = new Finale({ scene: ctx.scene, materials: ctx.materials, cast, player, dialogue, fx, hud });
    // Chapter 2 runs on the same world, cast and systems (see chapter2.js).
    this.collisionRef = ctx.collision;
    this.ch2 = new Chapter2({
      ch1: this, ctx, world, player, cast, hud, dialogue, fx, goob, graph, sightIgnore, yourCar: this.yourCar,
    });
    this.alarmEl = document.getElementById('alarm');
    for (const npc of cast.all) npc.onTalk = (n) => this.talkTo(n);
  }

  // Infected only attack during the outbreak (not in cutscenes or menus).
  get hostile() {
    return this.outbreak && !this.busy && HOSTILE_STATES.has(this.state);
  }

  // True while the player shouldn't be able to move or interact.
  get inputLocked() {
    return this.busy || this.dialogue.active || this.reader.active;
  }

  // Game speed (slow motion during the spill).
  get timeScale() {
    return this.spill.running ? this.spill.timeScale : 1;
  }

  // Everyone the outbreak gets (and the antidote has to cure): the whole
  // office except Marcy, who's in a suit with you.
  get patients() {
    return this.cast.all.filter((n) => !this.sidekick.is(n));
  }

  get curedCount() {
    return this.patients.filter((n) => n.cured).length;
  }

  // Inside the secure freezer?
  inFreezer(p) {
    const a = FREEZER_AREA;
    return p.x > a.x0 && p.x < a.x1 && p.z > a.z0 && p.z < a.z1 && p.y > -1 && p.y < 3;
  }

  objectiveFor(state) {
    const o = OBJECTIVES[state];
    if (state === 'CLEANUP') return o(this.goobLeft());
    if (state === 'SECURE') return o(this.hauler.loadedCount, this.nearestBin());
    if (state === 'CURE') return o(this.curedCount, this.patients.length, this.nearestInfected());
    if (state === 'INVESTIGATE') return o(this.filesFound, this.nearestFile()?.file.where);
    if (state === 'ESCAPE') return o(this.escapeTime ?? difficulty().lockdownSeconds);
    return o ?? null;
  }

  // Which chapter: 1 (The Infection) or 2 (The True Facility).
  start(chapter = 1) {
    this.chapter = chapter;
    this.breaches = 0;
    this.sidekick.release();
    this.ch2.stop();
    for (const npc of this.cast.all) {
      npc.person.root.visible = true;
      npc.collider.enabled = true;
      npc.frozen = false;
    }
    this.ending.reset();
    this.alarmEl.hidden = true;
    this.victoria.person.root.visible = true;
    this.victoria.collider.enabled = true;
    this.token++;
    this.busy = false;
    this.bossArrived = false;
    this.dialogue.close();
    this.world.reset();
    this.cast.reset();
    this.goob.reset();
    this.vacuum.reset();
    this.antidote.reset();
    this.spill.reset();
    this.hauler.reset();
    this.rack.vacuum.visible = true;
    this.antidoteProp.setVisible(true);
    for (const tape of this.tapes) tape.taken = false;
    for (const u of this.upgrades) { u.taken = false; u.shown(chapter === 1); }
    for (const f of this.files) f.found = false;
    this.outbreak = false;
    this.checkpoint = null;
    this.hud.setGoob(null);
    this.player.suited = false;
    this.player.suit = 100;
    this.player.lookTarget = null;
    this.fx.setVisor(false);
    this.freezerDoor.locked = FREEZER_LOCKED;
    this.lockingFreezer = false;
    this.managerDoor.setOpen(-1);
    this.yourCar.park();
    this.fx.fade(1, 0);
    this.fx.fade(0, 1.2);
    // Both chapters start at your desk on 2F.
    this.player.spawn(this.world.spawn);
    if (chapter === 2) {
      this.ch2.start();
      return;
    }
    this.beginIntro();
  }

  // At the office: your manager heads over to your desk.
  beginIntro() {
    this.setState('INTRO', OBJECTIVES.INTRO);
    this.later(1.5, () => this.cast.boss.walkPath(BOSS_ROUTE, () => { this.bossArrived = true; }));
  }

  // Debug: jump straight to a later objective (?stage= in the URL).
  skipTo(state) {
    if (state.startsWith('C2_')) {
      this.ch2.skipTo(state);
      return;
    }
    // Any skip starts at the office, at your desk (?at= can move you after).
    if (state === 'INTRO' || STAGES.includes(state)) {
      this.yourCar.park();
      this.player.spawn(this.world.spawn);
    }
    if (state === 'INTRO') {
      this.beginIntro();
      return;
    }
    const step = STAGES.indexOf(state);
    if (step < 0) return;
    this.token++; // cancels the manager's walk
    this.cast.boss.path = null;
    this.fx.fade(0, 0);
    if (step >= 1) this.putOnSuit();
    if (step >= 2) {
      this.world.setCanisterVisible(false);
      this.goob.splat({ x: 32, y: 0, z: 20.5 }, 2.6, 3.2, 9);
      this.hank.infect();
      this.startOutbreak();
    }
    if (step >= 3) this.equipVacuum();
    if (step >= 4) {
      this.goob.collected += this.goob.remaining;
      this.goob.blobs.clear();
      this.goob.spreading = false;
      this.world.elevator.repair();
    }
    if (step >= 5) for (const bin of this.hauler.bins) this.hauler.load(bin);
    if (step >= 6) this.sealFreezer();
    if (step >= 7) this.equipAntidote();
    if (step >= 8) for (const npc of this.patients) npc.cure(CURED_LINES[npc.name] ?? CURED_LINES.default);
    if (step >= 9) for (const f of this.files) f.found = true;
    if (state === 'ESCAPE') {
      this.player.spawn({ x: 21.4, y: 8, z: 4, yaw: -Math.PI / 2 });
      this.startEscape();
      return;
    }
    if (state === 'EPILOGUE') {
      this.startEpilogue();
      return;
    }
    this.setState(state, this.objectiveFor(state), false);
    // Checkpoint for retrying, but not an autosave: skipping ahead shouldn't
    // overwrite a real saved game.
    if (step >= 2) this.saveCheckpoint(false);
  }

  update(dt, input, active) {
    this.yourCar.update(dt, input, active);
    this.runTimers(dt);
    this.updateFreezerLock();
    this.updateHints(dt);
    this.updateSeep(dt);
    this.updateEscape(dt);
    this.ch2.update(dt);
    this.ending.update(dt);
    this.updateReinfection(dt);
    this.sidekick.update(dt, input, active && !this.inputLocked);
    this.spill.update(dt);
    this.hauler.update(dt, input, active && !this.inputLocked);

    if (this.state === 'INTRO' && this.bossArrived && !this.dialogue.active) {
      const boss = this.cast.boss.pos;
      const p = this.player.pos;
      const near = Math.hypot(p.x - boss.x, p.z - boss.z) < BRIEFING_RANGE && Math.abs(p.y - boss.y) < 1.5;
      if (near) this.startBriefing();
      else this.hud.setObjective(OBJECTIVES.INTRO_AWAY);
    }

    if (this.outbreak && this.state !== 'EPILOGUE' && this.state !== 'C2_END') {
      this.hud.setGoob({
        suit: this.player.suit,
        tank: this.vacuum.equipped ? this.vacuum.tank : null,
        capacity: this.vacuum.capacity,
        infinite: this.vacuum.infinite,
        cleaned: this.goob.cleanedPercent,
        breakdown: this.floorBreakdown(),
      });
    }

    if (this.state === 'CLEANUP' && this.goob.blobs.size === 0) {
      if (this.vacuum.tank > 0.01) this.hud.setObjective(OBJECTIVES.LAST_TANK);
      else this.startSecuring();
    }
  }

  setState(state, objective, announce = true) {
    this.state = state;
    if (announce && objective) this.hud.announceObjective(objective);
    else this.hud.setObjective(objective ?? null);
  }

  // Run fn after a delay in game time, unless the chapter restarts first.
  later(seconds, fn) {
    this.timers.push({ at: this.time + seconds, token: this.token, fn });
  }

  runTimers(dt) {
    this.time += dt;
    const due = this.timers.filter((t) => t.at <= this.time);
    this.timers = this.timers.filter((t) => t.at > this.time);
    for (const t of due) if (t.token === this.token) t.fn();
  }

  wait(seconds) {
    return new Promise((resolve) => this.later(seconds, resolve));
  }

  // ---------- Before the spill ----------

  async startBriefing() {
    if (this.state !== 'INTRO') return;
    const token = this.token;
    const boss = this.cast.boss;
    const walkBack = this.bossArrived;
    this.setState('BRIEFING', null, false);
    boss.path = null;
    boss.talking = true;
    this.player.lookTarget = boss.headPoint;

    await this.dialogue.play(BOSS_BRIEFING.map((text) => ({ speaker: boss.name, text })));
    if (token !== this.token) return;

    boss.talking = false;
    this.player.lookTarget = null;
    if (walkBack) boss.walkPath([...BOSS_ROUTE].reverse(), (n) => { n.yaw = Math.PI / 2; });
    // Marcy, at the desk behind yours, invites herself along.
    await this.sidekick.introduce();
    if (token !== this.token) return;
    this.setState('TO_LOCKERS', OBJECTIVES.TO_LOCKERS);
  }

  async talkTo(npc) {
    if (npc === this.cast.boss && this.state === 'INTRO') {
      this.startBriefing();
      return;
    }
    if (npc === this.victoria && this.state === 'CONFRONT') {
      this.confront();
      return;
    }
    if (this.dialogue.active || this.busy) return;
    // (Marcy has options, on Easy and Normal.)
    if (this.sidekick.is(npc) && this.sidekick.canTalk()) {
      this.sidekick.talk();
      return;
    }
    const token = this.token;
    npc.talking = true;
    this.player.lookTarget = npc.headPoint;
    await this.dialogue.play([{ speaker: npc.name, text: npc.nextLine() }]);
    if (token !== this.token) return;
    npc.talking = false;
    this.player.lookTarget = null;
  }

  putOnSuit() {
    this.world.props.suit.group.visible = false;
    this.player.suited = true;
    this.fx.setVisor(true);
    this.freezerDoor.locked = null;
  }

  async suitUp() {
    const token = this.token;
    this.busy = true;
    sfx.pickup();
    await this.fx.fade(1, 0.5);
    if (token !== this.token) return;
    this.putOnSuit();
    await this.wait(0.6);
    this.fx.fade(0, 0.7);
    this.busy = false;
    this.setState('TO_FREEZER', OBJECTIVES.TO_FREEZER);

    // Hank heads over to wait outside the freezer.
    this.hank.lines = [...HANK_WATCHING];
    this.hank.lineIndex = 0;
    this.hank.walkPath(BUILDING.hankWatch, (n) => { n.yaw = Math.PI / 2; });
  }

  // ---------- The spill ----------

  pickUpGoob() {
    this.busy = true;
    this.setState('SPILL', null, false);
    this.spill.start(() => this.afterSpill());
  }

  afterSpill() {
    this.startOutbreak();
    this.busy = false;
    this.setState('GET_VACUUM', OBJECTIVES.GET_VACUUM, false);
    this.hud.toast("The goob is loose, and it's in the vents! Everyone's infected.", 4.5);
    this.saveCheckpoint();
  }

  // Everyone turns, goob gets into the vents, the elevator jams, and it all
  // starts spreading.
  startOutbreak() {
    for (const npc of this.patients) if (!npc.infected) npc.infect();
    // Hank took the whole splash: he's a tough one (see TOUGH).
    this.hank.setTough(true);
    this.seepIn = difficulty().goobSeep || 0;
    // Goob starts on every floor, most of it on 1F (see OUTBREAK_SEEDS).
    for (const [area, [count, volume]] of Object.entries(OUTBREAK_SEEDS)) {
      const kind = area === 'Outside' ? 'floor' : 'vent';
      const spots = this.graph.nodes
        .filter((n) => n.kind === kind && this.areaOf(n) === area)
        .filter((n) => area !== 'Outside' || REACHABLE_OUTSIDE.has(this.world.roomAt(n.pos)?.id))
        .sort(() => Math.random() - 0.5);
      for (const node of spots.slice(0, count)) this.goob.spawn(node, volume);
    }
    this.world.elevator.jam();
    const car = this.world.elevator.carFloorPoint;
    if (!this.elevatorSpot) this.elevatorSpot = this.graph.addHidingSpot(car.x, car.y, car.z, 'elevator');
    this.goob.spawn(this.elevatorSpot, 1.5);
    this.goob.spreading = true;
    this.outbreak = true;
  }

  // Which area a goob spot is in (spots don't move, so it's worked out once).
  areaOf(node) {
    node.area ??= this.world.areaAt(node.pos);
    return node.area;
  }

  // What's left in each area: liters of goob during the cleanup (the bars
  // measure against all the goob there's been, so they shrink as you clean),
  // and how many coworkers are still infected during the cure.
  // Rows: { area, text, fill (0-1), clear }. Null when the difficulty doesn't
  // show it, or there's nothing to count.
  floorBreakdown() {
    if (!difficulty().floorBreakdown) return null;
    const totals = Object.fromEntries(AREAS.map((a) => [a, 0]));
    if (this.state === 'GET_VACUUM' || this.state === 'CLEANUP' || this.state === 'C2_CLEANUP') {
      for (const blob of this.goob.blobs.values()) {
        const area = this.areaOf(blob.node);
        if (area in totals) totals[area] += blob.volume;
      }
      const whole = this.goob.collected + this.goob.remaining;
      if (whole <= 0) return null;
      return {
        title: 'Goob by floor',
        rows: AREAS.map((area) => {
          const liters = totals[area];
          // Rounded up, so a floor with any goob left never reads "0 L".
          return { area, text: `${Math.ceil(liters - 1e-3)} L`, fill: liters / whole, clear: liters <= 1e-3 };
        }),
      };
    }
    if (this.state === 'CURE') {
      for (const npc of this.patients) if (npc.infected) totals[this.world.areaAt(npc.pos)] += 1;
      // Bars measure against everyone, so they shrink as you cure people.
      const everyone = this.patients.length;
      return {
        title: 'Infected by floor',
        rows: AREAS.map((area) => ({
          area, text: `${totals[area]}`, fill: totals[area] / everyone, clear: totals[area] === 0,
        })),
      };
    }
    return null;
  }

  // ---------- Cleanup ----------

  takeUpgrade(item) {
    sfx.pickup();
    item.taken = true;
    item.sync();
    this.vacuum.upgrade(item.kind);
    this.sidekick.react('upgrade');
    if (this.upgrades.every((u) => u.taken)) unlock('upgrades');
    this.hud.toast(`${item.toast} Checkpoint saved.`, 3.5);
    this.saveCheckpoint();
  }

  equipVacuum() {
    this.rack.vacuum.visible = false;
    this.vacuum.equip(true);
  }

  takeVacuum() {
    sfx.pickup();
    this.equipVacuum();
    this.setState('CLEANUP', this.objectiveFor('CLEANUP'));
    this.hud.toast('Left mouse: vacuum goob. Right mouse: blast infected away.', 5);
    this.saveCheckpoint();
  }

  binLabel(bin) {
    if (this.state === 'SECURE') return 'Grab the biohazard bin';
    return this.vacuum.tank > 0.5 ? `Empty tank into biohazard bin (${Math.floor(this.vacuum.tank)} L)` : 'Biohazard bin (your tank is empty)';
  }

  binEnabled(bin) {
    if (this.busy || bin.loaded) return false;
    if (this.state === 'SECURE') return !this.hauler.carrying && bin !== this.hauler.towed;
    return this.vacuum.equipped && (this.state === 'GET_VACUUM' || this.state === 'CLEANUP' || this.state === 'C2_CLEANUP');
  }

  emptyTank() {
    if (this.vacuum.tank <= 0.5) {
      this.hud.toast('Your tank is empty.', 2);
      return;
    }
    const amount = this.vacuum.empty();
    sfx.pour();
    this.hud.toast(`Emptied ${Math.round(amount)} L of goob into the bin. Checkpoint saved.`, 2.5);
    if (this.chapter === 2) this.ch2.saveCheckpoint();
    else this.saveCheckpoint();
  }

  takeTape(tape) {
    if (this.player.suit >= 100) {
      this.hud.toast("Your suit doesn't need patching yet.", 2);
      return;
    }
    tape.taken = true;
    sfx.pickup();
    this.player.suit = Math.min(100, this.player.suit + TAPE_REPAIR);
    this.hud.toast(`Patched your suit with duct tape: ${Math.ceil(this.player.suit)}%.`, 2.5);
  }

  // ---------- Securing the goob ----------

  startSecuring() {
    this.goob.spreading = false;
    this.world.elevator.repair();
    this.setState('SECURE', this.objectiveFor('SECURE'));
    this.hud.toast('Every drop is in the bins! Now wheel them into the freezer.', 4);
    this.saveCheckpoint();
  }

  binLoaded(count) {
    sfx.bin(this.player.pos);
    this.hud.toast(`Bin loaded into the freezer (${count}/${BIN_COUNT}). Checkpoint saved.`, 2.5);
    if (count >= BIN_COUNT) this.setState('LOCK_FREEZER', OBJECTIVES.LOCK_FREEZER);
    else this.hud.setObjective(this.objectiveFor('SECURE'));
    this.saveCheckpoint();
  }

  sealFreezer() {
    this.freezerDoor.reset();
    this.freezerDoor.locked = FREEZER_SEALED;
  }

  lockFreezer() {
    const inside = (p) => this.inFreezer(p);
    if (inside(this.player.pos)) {
      this.hud.toast('Step out of the freezer first.', 2);
      return;
    }
    // Nobody gets locked in with the goob, infected or not. (Marcy steps out
    // of the way herself.)
    this.sidekick.stepAside();
    const trapped = this.cast.all.filter((npc) => inside(npc.pos));
    if (trapped.length) {
      const who = trapped.length === 1 ? `${trapped[0].name} is` : `${trapped.length} people are`;
      this.hud.toast(`${who} still in the freezer. Get them out before you lock it.`, 3);
      return;
    }
    const door = this.freezerDoor;
    if (door.playerInDoorway(this.player)) {
      this.hud.toast('Step out of the doorway first.', 2);
      return;
    }
    const blocking = this.cast.all.find((npc) => door.playerInDoorway({ pos: npc.pos }));
    if (blocking) {
      this.hud.toast(`${blocking.name} is in the doorway.`, 2);
      return;
    }
    // Swing it shut; it locks once it's fully closed (see updateFreezerLock).
    door.toggle(this.player);
    this.lockingFreezer = true;
  }

  // The freezer only locks once the door is actually shut. If someone steps
  // into the doorway and it swings back open, locking is called off.
  updateFreezerLock() {
    if (!this.lockingFreezer) return;
    const door = this.freezerDoor;
    if (door.isOpen) {
      this.lockingFreezer = false;
      this.hud.toast('Keep clear of the door while it closes.', 2.5);
      return;
    }
    if (door.angle !== 0) return; // still swinging shut
    this.lockingFreezer = false;
    door.locked = FREEZER_SEALED;
    sfx.lock();
    this.hud.toast('Freezer locked.', 2);
    const token = this.token;
    this.setState('DALE_CALL', null, false);
    this.later(1.5, () => { if (token === this.token) this.daleCall(); });
  }

  // ---------- Curing everyone ----------

  async daleCall() {
    const token = this.token;
    sfx.intercom();
    await this.dialogue.play(DALE_CALL.map((text) => ({ speaker: 'Dale (intercom)', text })));
    if (token !== this.token) return;
    this.setState('GET_ANTIDOTE', OBJECTIVES.GET_ANTIDOTE);
    this.saveCheckpoint();
  }

  equipAntidote() {
    this.antidoteProp.setVisible(false);
    this.antidote.equip(true);
  }

  takeAntidote() {
    sfx.pickup();
    this.equipAntidote();
    this.setState('CURE', this.objectiveFor('CURE'));
    this.hud.toast('Hold F to spray the antidote. Blast them back with right mouse if they get too close.', 5);
    this.saveCheckpoint();
  }

  // Hard: during the cure, an infected coworker who stays up against a
  // cured one re-infects them (not while everyone's holding still).
  updateReinfection(dt) {
    if (this.state !== 'CURE' || !difficulty().reinfect || this.antidote.spraying) {
      this.contact.clear();
      return;
    }
    for (const victim of this.patients) {
      if (!victim.cured) continue;
      const carrier = this.cast.all.find((n) => n.infected && n.brain?.state !== 'stunned'
        && Math.abs(n.pos.y - victim.pos.y) < 1
        && Math.hypot(n.pos.x - victim.pos.x, n.pos.z - victim.pos.z) < REINFECT_RANGE);
      if (!carrier) {
        this.contact.delete(victim);
        continue;
      }
      const t = (this.contact.get(victim) ?? 0) + dt;
      this.contact.set(victim, t);
      if (t < REINFECT_TIME) continue;
      this.contact.delete(victim);
      victim.infect();
      sfx.moan(victim.pos, 0.9);
      this.hud.toast(`${carrier.name} re-infected ${victim.name}! (${this.curedCount}/${this.patients.length} cured)`, 3);
      this.hud.setObjective(this.objectiveFor('CURE'));
    }
  }

  cureNpc(npc) {
    if (this.chapter === 2) {
      if (this.ch2.cured(npc)) unlock('firstCure');
      return;
    }
    unlock('firstCure');
    if (npc.tough) unlock('hank');
    npc.cure(CURED_LINES[npc.name] ?? CURED_LINES.default);
    sfx.cure(npc.pos);
    this.fx.flash('#8fd8ff', 0.3);
    const cured = this.curedCount;
    const total = this.patients.length;
    this.hud.toast(`${npc.name} is cured! (${cured}/${total})`, 2.5);
    this.hud.setObjective(this.objectiveFor('CURE'));
    this.saveCheckpoint();
    if (cured >= total) this.finale();
  }

  async finale() {
    const token = this.token;
    this.setState('FINALE', null, false);
    await this.wait(1.5);
    if (token !== this.token) return;
    sfx.intercom();
    await this.dialogue.play(DALE_THANKS.map((text) => ({ speaker: 'Dale (intercom)', text })));
    if (token !== this.token) return;
    // Everyone's fine. Except something isn't.
    this.setState('INVESTIGATE', this.objectiveFor('INVESTIGATE'));
    this.saveCheckpoint();
    this.checkInvestigation();
  }

  // ---------- The truth about goob ----------

  get filesFound() {
    return this.files.filter((f) => f.found).length;
  }

  async readFile(item) {
    item.found = true;
    sfx.pickup();
    if (this.chapter === 1 && this.filesFound === this.files.length) unlock('files1');
    this.onFileFound?.(item.file);
    await this.reader.open(item.file);
    this.sidekick.onFileRead();
    const saved = this.outbreak && this.chapter === 1; // (chapter 2's checkpoints don't keep files)
    this.hud.toast(`File found (${this.filesFound}/${this.files.length}).${saved ? ' Checkpoint saved.' : ''} Pressing 'J' shows your files again.`, 2.5);
    if (this.state === 'INVESTIGATE') this.hud.setObjective(this.objectiveFor('INVESTIGATE'));
    // Every file is a checkpoint (and the autosave), once there's anything to lose.
    if (saved) this.saveCheckpoint();
    this.checkInvestigation();
  }

  // The unread file closest to you (another floor counts as further away),
  // for the investigation's hint.
  nearestFile() {
    const p = this.player.pos;
    let best = null;
    let bestScore = Infinity;
    for (const item of this.files) {
      if (item.found) continue;
      const at = item.file.at;
      const score = Math.hypot(at.x - p.x, at.z - p.z) + Math.abs(at.y - p.y) * 6;
      if (score < bestScore) {
        bestScore = score;
        best = item;
      }
    }
    return best;
  }

  // Keep the objective's "nearest one" hints up to date as you move: the
  // nearest unread file while investigating, and the nearest goob, bin or
  // infected coworker once there are only a few left.
  updateHints(dt) {
    if (!['INVESTIGATE', 'CLEANUP', 'SECURE', 'CURE'].includes(this.state) || this.busy) return;
    if (this.state === 'CLEANUP' && this.goob.blobs.size === 0) return; // (LAST_TANK)
    this.hintIn = (this.hintIn ?? 0) - dt;
    if (this.hintIn > 0) return;
    this.hintIn = 1;
    this.hud.setObjective(this.objectiveFor(this.state));
  }

  // Score for "nearest": distance, with another floor counting as further.
  nearness(at) {
    const p = this.player.pos;
    return Math.hypot(at.x - p.x, at.z - p.z) + Math.abs(at.y - p.y) * 6;
  }

  nearestOf(items, posOf) {
    let best = null;
    let bestScore = Infinity;
    for (const item of items) {
      const score = this.nearness(posOf(item));
      if (score < bestScore) {
        bestScore = score;
        best = item;
      }
    }
    return best;
  }

  // Only a few patches of goob left: how many, and where the nearest is.
  goobLeft() {
    const blobs = [...this.goob.blobs.values()];
    if (!blobs.length || blobs.length > FEW_GOOB) return null;
    const blob = this.nearestOf(blobs, (b) => b.node.pos);
    return { count: blobs.length, where: this.world.locationAt(blob.node.pos) };
  }

  nearestBin() {
    const left = this.hauler.bins.filter((b) => !b.loaded);
    if (!left.length || left.length > FEW_BINS) return null;
    return this.world.locationAt(this.nearestOf(left, (b) => b.group.position).group.position);
  }

  nearestInfected() {
    const infected = this.patients.filter((n) => n.infected && n.person.root.visible);
    if (!infected.length || infected.length > FEW_INFECTED) return null;
    const npc = this.nearestOf(infected, (n) => n.pos);
    return { name: npc.name, where: this.world.locationAt(npc.pos) };
  }

  // Normal and Hard: every so often, the floor with the most goob on it
  // (if that's a lot) seeps some through the vents onto the floor above or
  // below with the least, even one you've already cleaned.
  updateSeep(dt) {
    const every = difficulty().goobSeep;
    if (!every || this.busy || !this.goob.spreading) return;
    if (this.state !== 'GET_VACUUM' && this.state !== 'CLEANUP') return;
    this.seepIn = (this.seepIn ?? every) - dt;
    if (this.seepIn > 0) return;
    this.seepIn = every;
    const totals = Object.fromEntries(SEEP_FLOORS.map((a) => [a, 0]));
    for (const blob of this.goob.blobs.values()) {
      const area = this.areaOf(blob.node);
      if (area in totals) totals[area] += blob.volume;
    }
    const from = SEEP_FLOORS.reduce((a, b) => (totals[b] > totals[a] ? b : a));
    if (totals[from] < SEEP_FROM) return;
    const i = SEEP_FLOORS.indexOf(from);
    const to = [SEEP_FLOORS[i - 1], SEEP_FLOORS[i + 1]].filter(Boolean).sort((a, b) => totals[a] - totals[b])[0];
    const vents = this.graph.nodes.filter((n) => n.kind === 'vent' && this.areaOf(n) === to);
    const empty = vents.filter((n) => !this.goob.blobs.has(n.id));
    const pool = empty.length ? empty : vents;
    if (!pool.length) return;
    const vent = pool[Math.floor(Math.random() * pool.length)];
    this.goob.spawn(vent, SEEP_VOLUME);
    sfx.squelch(vent.pos);
    this.hud.toast(`Goob is seeping through the vents from ${from} to ${to}. Don't leave a floor too long!`, 3.5);
    if (this.state === 'CLEANUP') this.hud.setObjective(this.objectiveFor('CLEANUP'));
  }

  // Enough files read after the cure: time to see Victoria.
  checkInvestigation() {
    if (this.state !== 'INVESTIGATE' || this.filesFound < FILES_NEEDED) return;
    this.setState('CONFRONT', OBJECTIVES.CONFRONT);
    this.hud.toast("It all points to one person. Victoria's waiting in the 3F boardroom.", 4);
    this.sendVictoriaToBoardroom();
    this.saveCheckpoint();
  }

  sendVictoriaToBoardroom() {
    const v = this.victoria;
    v.path = null;
    v.onArrive = null;
    v.mode = 'stand';
    v.pos.set(VICTORIA_BOARDROOM.x, VICTORIA_BOARDROOM.y, VICTORIA_BOARDROOM.z);
    v.yaw = -Math.PI / 2; // facing down the table, toward the door
  }

  async confront() {
    const token = this.token;
    const v = this.victoria;
    v.talking = true;
    this.player.lookTarget = v.headPoint;
    const lines = CONFRONTATION.map((text) => ({ speaker: 'Victoria', text }));
    await this.dialogue.play(lines);
    if (token !== this.token) return;
    v.talking = false;
    this.player.lookTarget = null;
    // You're exposing her: she locks the building down and lets the goob
    // loose. Get out.
    this.startEscape();
  }

  // ---------- The escape (after exposing Victoria) ----------

  // Victoria hits the lockdown: klaxons, the elevator shuts down, goob
  // pours out of the vents on the upper floors, and the coworkers up there
  // are infected again. Get out of the building before it seals.
  startEscape() {
    this.busy = false;
    this.player.lookTarget = null;
    this.setState('ESCAPE', OBJECTIVES.ESCAPE(difficulty().lockdownSeconds));
    this.lockdown();
    for (const npc of this.escapeInfected()) npc.infect();
    for (const node of this.graph.nodes) {
      if (node.kind === 'vent' && node.pos.y > 3) this.goob.spawn(node, 2);
    }
    this.goob.spreading = true;
    this.hud.toast('Victoria slams the alarm. LOCKDOWN. The goob\u2019s loose again: get out!', 4);
    this.saveCheckpoint();
  }

  // Everyone on 3F, and the coworkers on 2F nearest the stairwell.
  escapeInfected() {
    const cured = this.patients.filter((n) => !n.infected && n !== this.victoria && n !== this.cast.boss);
    const top = cured.filter((n) => n.pos.y > 7);
    const second = cured.filter((n) => n.pos.y > 3 && n.pos.y < 7)
      .sort((a, b) => a.pos.distanceTo(STAIRWELL_2F) - b.pos.distanceTo(STAIRWELL_2F))
      .slice(0, ESCAPE_INFECT_2F);
    return [...top, ...second];
  }

  // The lockdown itself (also when a checkpoint during the escape is loaded):
  // Victoria's gone, the elevator's out, the alarm's going and the clock's
  // running.
  lockdown() {
    const v = this.victoria;
    v.talking = false;
    v.path = null;
    v.person.root.visible = false;
    v.collider.enabled = false;
    v.talkable = false;
    this.world.elevator.jam();
    this.escapeTime = difficulty().lockdownSeconds;
    this.klaxonIn = 0;
    this.alarmEl.hidden = false;
  }

  updateEscape(dt) {
    if (this.state !== 'ESCAPE' || this.busy) return;
    this.escapeTime -= dt;
    this.klaxonIn -= dt;
    if (this.klaxonIn <= 0) {
      this.klaxonIn = KLAXON_EVERY;
      sfx.klaxon();
    }
    this.hud.setObjective(OBJECTIVES.ESCAPE(Math.max(0, this.escapeTime)));
    if (this.world.areaAt(this.player.pos) === 'Outside') this.startEpilogue();
    else if (this.escapeTime <= 0) this.sealedIn();
  }

  // Out of time: the building seals with you inside. Retry from the start of
  // the escape.
  async sealedIn() {
    const token = this.token;
    this.busy = true;
    this.alarmEl.hidden = true;
    this.setState('BREACHED', null, false);
    sfx.lock();
    await this.fx.fade(1, 1.5);
    if (token !== this.token) return;
    this.onBreach?.({
      title: 'Locked in',
      text: 'The lockdown sealed the building with you inside. Victoria\u2019s files are going in the shredder. So are you.',
    });
  }

  // You made it out: the arrest, your coworkers, the news and the credits.
  async startEpilogue() {
    const token = this.token;
    this.busy = true;
    this.alarmEl.hidden = true;
    this.goob.spreading = false;
    this.setState('EPILOGUE', null, false);
    // (Out of your car, if you were sitting in it, and back in its stall.)
    this.yourCar.park();
    this.hud.setGoob(null);
    this.vacuum.equip(false); // (a cutscene: nothing in your hands)
    await this.ending.run(this.victoria);
    if (token !== this.token) return;
    this.onEnd?.({ title: ENDING.title, text: ENDING.text, hint: 'Thanks for playing The Goob Infection.' });
  }

  // ---------- Getting hurt ----------

  // An infected coworker's lunge landed.
  hurtPlayer(npc) {
    if (!this.hostile || this.god) return; // (god: the debug cheat)
    const before = this.player.suit;
    this.player.suit = Math.max(0, before - INFECTED.damage * (npc.tough?.damage ?? 1));
    this.player.shakeFor(0.35);
    this.player.kick(npc.pos);
    this.fx.flash('#ff3a2a', 0.2);
    this.fx.hurt(npc.tough ? 1.4 : 1);
    sfx.hurt();
    this.sidekick.react('hit');
    const after = this.player.suit;
    if (after <= 0) {
      this.breach();
    } else if (before > 50 && after <= 50) {
      this.hud.toast('Suit integrity at 50%. Find duct tape to patch it.', 3);
    } else if (before > 25 && after <= 25) {
      this.hud.toast('WARNING: suit integrity critical!', 3);
    }
  }

  async breach() {
    this.breaches++; // (for the Airtight achievement: see main.js endChapter)
    const token = this.token;
    this.busy = true;
    this.hauler.drop();
    this.setState('BREACHED', null, false);
    this.fx.flash('#6cff4a', 1.2);
    sfx.breach();
    await this.fx.fade(1, 1.5);
    if (token !== this.token) return;
    this.onBreach?.();
  }

  // ---------- Checkpoints ----------
  // Taken at each story step after the spill, each tank emptied, each bin
  // loaded and each cure.

  saveCheckpoint(autosave = true) {
    const p = this.player;
    this.checkpoint = {
      state: this.state,
      player: { x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw },
      suit: p.suit,
      vacuum: { equipped: this.vacuum.equipped, tank: this.vacuum.tank },
      antidote: this.antidote.equipped,
      goob: this.goob.snapshot(),
      bins: this.hauler.snapshot(),
      freezerSealed: this.freezerDoor.locked === FREEZER_SEALED,
      elevatorJammed: this.world.elevator.jammed,
      npcs: this.cast.all.map((n) => ({ x: n.pos.x, y: n.pos.y, z: n.pos.z, yaw: n.yaw, cured: n.cured })),
      tapes: this.tapes.map((t) => t.taken),
      upgrades: [...this.vacuum.upgrades],
      files: this.files.map((f) => f.found),
      // Each door: 0 shut, or which way it swung open (1 / -1).
      doors: this.world.doors.map((d) => Math.sign(d.target)),
    };
    if (autosave) this.onCheckpoint?.(this.checkpoint);
  }

  get hasCheckpoint() {
    return !!this.checkpoint;
  }

  // Put the world back the way a checkpoint describes it (also used to
  // continue a saved game).
  restoreCheckpoint(checkpoint = this.checkpoint) {
    const c = checkpoint;
    if (!c) return false;
    if (c.chapter === 2) {
      this.chapter = 2;
      for (const u of this.upgrades) u.shown(false);
      this.ch2.restore(c);
      return true;
    }
    this.checkpoint = c;
    this.token++;
    this.busy = false;
    this.lockingFreezer = false;
    this.dialogue.close();
    this.spill.reset();
    this.hud.toast('', 0);
    this.world.setCanisterVisible(false);
    this.putOnSuit();
    this.yourCar.park();
    this.player.spawn(c.player);
    this.player.suit = c.suit;
    this.player.lookTarget = null;
    this.vacuum.reset();
    this.vacuum.equip(c.vacuum.equipped);
    for (const kind of c.upgrades ?? []) this.vacuum.upgrade(kind);
    for (const u of this.upgrades) { u.taken = this.vacuum.upgrades.has(u.kind); u.shown(true); }
    this.vacuum.tank = Math.min(c.vacuum.tank, this.vacuum.capacity);
    this.rack.vacuum.visible = !c.vacuum.equipped;
    this.antidote.reset();
    if (c.antidote) this.equipAntidote();
    else this.antidoteProp.setVisible(true);
    this.goob.restore(c.goob);
    this.hauler.restore(c.bins);
    // Doors as they were (older saves didn't record them: leave them be).
    c.doors?.forEach((open, i) => {
      const door = this.world.doors[i];
      if (!door) return;
      if (open) door.setOpen(open);
      else door.reset();
    });
    if (c.freezerSealed) this.sealFreezer();
    this.world.elevator.jam();
    if (!c.elevatorJammed) this.world.elevator.repair();
    // (Saved mid-ride: back in the car, at a floor.)
    if (this.world.settleInElevator(this.player.pos)) this.player.updateCamera();
    const car = this.world.elevator.carFloorPoint;
    if (!this.elevatorSpot) this.elevatorSpot = this.graph.addHidingSpot(car.x, car.y, car.z, 'elevator');
    // Anyone the checkpoint doesn't cover is infected where they stand (so the
    // chapter can always be finished).
    for (const npc of this.cast.all.slice(c.npcs.length)) if (!npc.infected && !this.sidekick.is(npc)) npc.infect();
    c.npcs.forEach((s, i) => {
      const npc = this.cast.all[i];
      if (!npc) return;
      npc.pos.set(s.x, s.y, s.z);
      npc.yaw = s.yaw;
      // (Marcy's with you, never infected: she picks up following you.)
      if (this.sidekick.is(npc)) {
        npc.path = null;
        if (npc.infected) { npc.brain = null; npc.mode = 'stand'; npc.person.setInfected(false); }
        return;
      }
      if (s.cured) {
        npc.cure(CURED_LINES[npc.name] ?? CURED_LINES.default);
      } else {
        if (!npc.infected) npc.infect();
        npc.home.copy(npc.pos);
        npc.brain.reset(2.5);
      }
    });
    // (Hank's still the tough one, if he's not cured yet.)
    if (this.hank.infected) this.hank.setTough(true);
    this.seepIn = difficulty().goobSeep || 0;
    this.tapes.forEach((t, i) => { t.taken = !!c.tapes[i]; });
    this.files.forEach((f, i) => { f.found = !!c.files?.[i]; });
    // Saves from when fewer files were needed go back to investigating.
    const state = c.state === 'CONFRONT' && this.filesFound < FILES_NEEDED ? 'INVESTIGATE' : c.state;
    if (state === 'CONFRONT') this.sendVictoriaToBoardroom();
    this.ending.reset();
    this.alarmEl.hidden = true;
    this.victoria.person.root.visible = true;
    this.victoria.collider.enabled = true;
    if (state === 'ESCAPE') this.lockdown();
    this.outbreak = true;
    this.setState(state, this.objectiveFor(state), false);
    this.fx.fade(1, 0);
    this.fx.fade(0, 0.8);
    return true;
  }
}
