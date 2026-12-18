import * as THREE from 'three';
import { sfx } from '../core/sound.js';

// Marcy, your back-to-back desk neighbor ("technically I'm your emotional
// support coworker"), comes along for chapter 1. She joins after Dale's
// briefing, suits up when you do (so the goob never gets her), follows you
// around, shoves infected coworkers off you during the outbreak, and has
// something to say about how it's going. Talk to her for a hint.
//
// She's still one of the cast (so doors, crowds and talking all work as
// usual); Chapter1 leaves her out of the outbreak and the cure count.

const NAME = 'Marcy';
// Not following: before the briefing's over, the ending, and chapter 2.
const NOT_FOLLOWING = new Set(['MORNING', 'INTRO', 'BRIEFING', 'EPILOGUE']);

const WALK = 3.0;              // m/s (you walk at 3.4)
const JOG = 4.6;               // ... catching up when she's fallen behind
const CATCH_UP = 6;            // meters away: jog
const CLOSE = 2.2;             // meters: close enough, stand still
const SLOT_SLACK = 0.6;        // close enough to her place behind you
const REPLAN = 0.4;            // seconds between working out where to walk
const LOST_AFTER = 6;          // seconds out of reach (another floor, far behind) ...
const LOST_RANGE = 14;         // ... meters counts as out of reach
const GIVE_UP = 15;            // seconds lost: she catches up even if you're looking

const SHOVE = {
  every: 5,          // seconds between shoves
  guard: 2.6,        // meters from you: an infected this close is a threat
  reach: 1.6,        // meters from her: close enough to shove
  run: 3.5,          // meters from her: too far to get to in time
};
const BARK_GAP = 7;  // seconds between her chatty lines (story lines always play)

const INTRO = [
  { speaker: NAME, text: 'Psst. Champ. Back-to-back desks, remember? Emotional support coworker.' },
  { speaker: NAME, text: 'You are not carrying a jar of space goob through this building on your own. I’m coming with you.' },
  { speaker: 'Champ', text: 'Dale didn’t say anything about a plus-one.' },
  { speaker: NAME, text: 'Dale doesn’t say anything about most things. Lead the way. I’ll grab a suit too.' },
];

// What she says when you talk to her: a hint for what you're doing.
const HINTS = {
  TO_LOCKERS: ['Locker room’s down on 1F, first door on the left down the hall.', 'Suit first. Legal made Dale say it, and now I’m saying it.'],
  TO_FREEZER: ['The secure freezer’s in the back corner of the loading dock. Hank’s waiting for us.', 'Nice and slow with the jar. I mean it. I sit next to you. I’ve seen you carry coffee.'],
  SPILL: ['...'],
  GET_VACUUM: ['The containment vacuum! On the rack beside the freezer door. Grab it!'],
  CLEANUP: [
    'Suck it up, then empty the tank into one of the yellow biohazard bins. I’ll keep them off you.',
    'If your suit takes a beating, there’s duct tape lying around. Tape fixes everything.',
    'Right mouse blasts them back. I shove. Between us we’re a very weird team.',
    'Terry swears there’s an XL tank stashed behind the racks in the B1 server room. Fewer trips to the bins.',
    'Somebody left a turbo nozzle up in the 3F records room. Way at the back. Executives never vacuum.',
  ],
  SECURE: ['Grab a bin, push it into the freezer, let go. Like a shopping cart full of regret.'],
  LOCK_FREEZER: ['Shut the freezer and lock it. Check nobody’s inside first. Including me.'],
  DALE_CALL: ['Shh. It’s Dale.'],
  GET_ANTIDOTE: ['The infirmary. The old storage room next to the elevator, on 1F.'],
  CURE: [
    'Hold F and spray them. I’ll shove anyone who gets too close.',
    'Start with Kevin. Actually, start with Dale.',
    'Hank needs a long spray. Blast him first, then hold F and don\u2019t let go.',
  ],
  FINALE: ['Is that everyone? I think that’s everyone.'],
  INVESTIGATE: [
    'Read the files around the building. Something about this place stinks, and it isn’t just the goob.',
    'Press J to look over what you’ve found.',
  ],
  CONFRONT: ['Victoria’s in the 3F boardroom. I’ll be right behind you. Slightly behind. Behind-ish.'],
  ESCAPE: ['Talk later! RUN! Out of the building!'],
};

// Something to say once, when the story gets there.
const ON_STATE = {
  TO_FREEZER: 'How do I look? Don’t answer that.',
  GET_VACUUM: 'Champ. That was the goob. That was ALL the goob. And it’s in the vents. Get the vacuum!',
  CLEANUP: 'You vacuum, I’ll keep them off you. Go!',
  SECURE: 'Every drop! Now the bins go in the freezer.',
  GET_ANTIDOTE: 'Antidote. Infirmary. Next to the elevator. Let’s go.',
  CURE: 'Spray everyone. I’ll watch your back.',
  INVESTIGATE: 'We did it. I’m putting “goob wrangler” on my résumé. ...Wait. Why does Victoria have a goob plaque?',
  CONFRONT: 'It’s her. It was always her. Boardroom, 3F.',
  ESCAPE: 'She locked us in! Out, out, out! Front doors!',
};
const SHOVE_LINES = [
  (n) => `Back off, ${n}!`,
  (n) => `Sorry, ${n}! Nothing personal!`,
  (n) => `Not today, ${n}.`,
  (n) => `Hands off my coworker, ${n}!`,
  (n) => `${n}, we talked about personal space!`,
];
const HANK = 'That\u2019s Hank! He took the whole splash. Blasts barely slow him down, and he\u2019ll need a LOT of antidote.';
const SUIT_LOW = 'Your suit’s looking rough, Champ. Find some duct tape!';
const FILE_LINES = [
  'What does it say? ...Oh. Oh no.',
  'I knew the coffee machine was too nice.',
  'Keep reading. I’ll keep watch. Ish.',
];

// ?report: log what she does (testing).
const REPORT = new URLSearchParams(location.search).has('report');
const tmpOrigin = new THREE.Vector3();
const tmpDir = new THREE.Vector3();

export class Sidekick {
  constructor({ ch1, cast, player, hud, dialogue, collision }) {
    Object.assign(this, { ch1, cast, player, hud, dialogue, collision });
    this.npc = cast.all.find((n) => n.name === NAME);
    this.joined = false;
    this.lastState = null;
    this.replanIn = 0;
    this.lostFor = 0;
    this.shoveIn = SHOVE.every;
    this.barkIn = 0;
    this.warnedSuit = false;
    this.warnedTough = false;
    this.side = 1; // which side of you she walks on (1 right, -1 left)
  }

  // Is this the sidekick (left out of the outbreak and the cure)?
  is(npc) {
    return npc === this.npc;
  }

  // After Dale's briefing: she turns round and invites herself along.
  async introduce() {
    const npc = this.npc;
    const ch1 = this.ch1;
    const token = ch1.token;
    npc.talking = true;
    this.player.lookTarget = npc.headPoint;
    await this.dialogue.play(INTRO);
    if (token !== ch1.token) return;
    npc.talking = false;
    this.player.lookTarget = null;
  }

  join() {
    const npc = this.npc;
    this.joined = true;
    npc.path = null;
    npc.onArrive = null;
    npc.brain = null;
    npc.mode = 'stand';
    // (Cured people walk with collision and open doors: see NPC.move.)
    npc.cured = true;
    npc.talkable = true;
    npc.person.setInfected(false);
    npc.speed = WALK;
    this.replanIn = 0;
    this.lostFor = 0;
    this.shoveIn = SHOVE.every;
    this.lastState = null;
    this.warnedTough = false;
  }

  // Back to her desk (a new game, the ending, chapter 2).
  release() {
    if (!this.joined) return;
    this.joined = false;
    this.npc.reset();
    this.npc.person.setSuited(false);
    this.hud.bark(null);
  }

  get following() {
    const ch1 = this.ch1;
    return ch1.chapter === 1 && !NOT_FOLLOWING.has(ch1.state);
  }

  update(dt) {
    if (!this.following) {
      this.release();
      return;
    }
    if (!this.joined) this.join();
    const npc = this.npc;
    npc.person.setSuited(this.player.suited);
    if (this.dialogue.active) this.hud.bark(null);
    this.barkIn -= dt;
    this.onStateChange();
    this.watchSuit();
    this.watchTough();
    if (this.ch1.busy) return;
    this.follow(dt);
    this.guard(dt);
  }

  // A new objective: something to say, and new hints.
  onStateChange() {
    const state = this.ch1.state;
    if (state === this.lastState) return;
    const first = this.lastState === null; // (just joined: a checkpoint, a skip)
    this.lastState = state;
    this.npc.lines = [...(HINTS[state] ?? ['Right behind you.'])];
    this.npc.lineIndex = 0;
    if (!first && ON_STATE[state]) this.say(ON_STATE[state], true);
  }

  watchSuit() {
    const suit = this.player.suit;
    if (suit > 40) this.warnedSuit = false;
    else if (!this.warnedSuit && suit <= 25 && this.ch1.outbreak) {
      this.warnedSuit = true;
      this.say(SUIT_LOW, true);
    }
  }

  // The first time the tough one (Hank) comes after you.
  watchTough() {
    if (this.warnedTough || !this.ch1.hostile) return;
    const p = this.player.pos;
    const tough = this.cast.all.find((n) => n.tough && n.infected && n.brain?.state === 'chase'
      && Math.abs(n.pos.y - p.y) < 1 && Math.hypot(n.pos.x - p.x, n.pos.z - p.z) < 9);
    if (!tough) return;
    this.warnedTough = true;
    this.say(HANK, true);
  }

  // A file was read (Chapter1.readFile).
  onFileRead() {
    if (this.joined) this.say(FILE_LINES[Math.floor(Math.random() * FILE_LINES.length)]);
  }

  // story: always (the story moving on); otherwise only now and then.
  say(text, story = false) {
    if (!story && this.barkIn > 0) return;
    if (this.dialogue.active) return;
    this.barkIn = BARK_GAP;
    this.hud.bark(NAME, text, story ? 4.5 : 3);
    if (REPORT) console.log(`[report] Marcy says: ${text}`);
  }

  // ---------- Following ----------

  // Her place: a step behind you and off to one side, pulled in short of any
  // wall so it's on your side of it. Never inside the secure freezer while
  // you're outside it (she'd be in the way of locking it).
  slot() {
    const p = this.player.pos;
    const back = { x: Math.sin(this.player.yaw), z: Math.cos(this.player.yaw) };
    const right = { x: back.z, z: -back.x };
    const tries = [[1.3, 0.7 * this.side], [1.3, -0.7 * this.side], [0.2, 1.1 * this.side], [0.2, -1.1 * this.side], [1.6, 0]];
    let best = null;
    for (const [b, r] of tries) {
      const ox = back.x * b + right.x * r;
      const oz = back.z * b + right.z * r;
      const len = Math.hypot(ox, oz);
      tmpOrigin.set(p.x, p.y + 0.6, p.z);
      tmpDir.set(ox / len, 0, oz / len);
      const room = this.collision.raycastWalls(tmpOrigin, tmpDir, len + 0.4) - 0.4;
      const k = Math.max(0.3, Math.min(len, room)) / len;
      const spot = new THREE.Vector3(p.x + ox * k, p.y, p.z + oz * k);
      if (this.ch1.inFreezer(spot) && !this.ch1.inFreezer(p)) continue;
      if (k >= 0.99) return spot;
      if (!best || k > best.k) best = { spot, k };
    }
    return best?.spot ?? new THREE.Vector3(p.x, p.y, p.z);
  }

  follow(dt) {
    const npc = this.npc;
    const p = this.player.pos;
    const dx = p.x - npc.pos.x;
    const dz = p.z - npc.pos.z;
    const dist = Math.hypot(dx, dz);
    const sameFloor = Math.abs(p.y - npc.pos.y) < 1;

    // Lost (left behind on another floor, or a long way back): catch up when
    // you're not looking, or after a while anyway.
    this.lostFor = !sameFloor || dist > LOST_RANGE ? this.lostFor + dt : 0;
    if (this.lostFor > LOST_AFTER && (!this.inView() || this.lostFor > GIVE_UP)) {
      this.warp(this.slot());
      return;
    }

    npc.speed = dist > CATCH_UP || !sameFloor ? JOG : WALK;
    this.replanIn -= dt;
    if (this.replanIn > 0 || npc.talking) return;
    this.replanIn = REPLAN;
    const slot = this.slot();
    const atSlot = Math.hypot(npc.pos.x - slot.x, npc.pos.z - slot.z) < SLOT_SLACK;
    if (sameFloor && (atSlot || dist < CLOSE)) {
      npc.path = null;
      // Keep an eye on where you're looking.
      npc.yaw = npc.yaw + Math.atan2(Math.sin(this.player.yaw + Math.PI - npc.yaw), Math.cos(this.player.yaw + Math.PI - npc.yaw)) * 0.3;
      return;
    }
    const nav = npc.env?.nav;
    const route = nav ? nav.path(nav.nearest(npc.pos), nav.nearest(slot), true) ?? [] : [];
    npc.walkPath([...route.slice(1), slot]);
  }

  // Can you see her (roughly: in front of you and not too far)?
  inView() {
    const p = this.player.pos;
    const npc = this.npc.pos;
    const dx = npc.x - p.x;
    const dz = npc.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d > 30 || Math.abs(npc.y - p.y) > 3) return false;
    const fx = -Math.sin(this.player.yaw);
    const fz = -Math.cos(this.player.yaw);
    return (dx * fx + dz * fz) / (d || 1) > 0.35;
  }

  warp(spot) {
    const npc = this.npc;
    npc.path = null;
    npc.pos.set(spot.x, spot.y, spot.z);
    npc.move(0, 0); // (settles onto the floor there)
    npc.resetProgress();
    npc.syncBody();
    this.lostFor = 0;
    this.replanIn = 0;
  }

  // Out of the way (locking the freezer): to your side, outside the freezer.
  stepAside() {
    if (!this.joined) return;
    const npc = this.npc;
    if (!this.ch1.inFreezer(npc.pos) && !this.ch1.freezerDoor.playerInDoorway({ pos: npc.pos })) return;
    this.warp(this.slot());
  }

  // ---------- Helping ----------

  // Now and then, shove an infected coworker who's on you (or on her) away.
  guard(dt) {
    this.shoveIn -= dt;
    if (this.shoveIn > 0 || !this.ch1.hostile) return;
    const npc = this.npc;
    const p = this.player.pos;
    let target = null;
    let best = Infinity;
    for (const o of this.cast.all) {
      const brain = o.brain;
      if (!o.infected || !brain || !o.person.root.visible) continue;
      if (brain.state === 'stunned' || brain.state === 'dazed') continue;
      if (Math.abs(o.pos.y - npc.pos.y) > 1) continue;
      const fromHer = Math.hypot(o.pos.x - npc.pos.x, o.pos.z - npc.pos.z);
      const fromYou = Math.hypot(o.pos.x - p.x, o.pos.z - p.z);
      const threat = fromYou < SHOVE.guard || fromHer < SHOVE.reach;
      if (!threat || fromHer > SHOVE.run || fromHer >= best) continue;
      best = fromHer;
      target = o;
    }
    if (!target) return;
    this.shoveIn = SHOVE.every;
    // She closes the gap and shoves: they stagger back, away from her.
    if (best > SHOVE.reach) {
      const k = (best - SHOVE.reach * 0.8) / best;
      npc.move((target.pos.x - npc.pos.x) * k, (target.pos.z - npc.pos.z) * k);
    }
    const away = new THREE.Vector3(target.pos.x - npc.pos.x, 0, target.pos.z - npc.pos.z);
    if (away.lengthSq() < 1e-4) away.set(Math.sin(npc.yaw), 0, Math.cos(npc.yaw));
    npc.yaw = Math.atan2(away.x, away.z);
    target.brain.stun(away.normalize());
    sfx.shove(target.pos);
    if (REPORT) console.log(`[report] Marcy shoved ${target.name} (${best.toFixed(1)} m from her)`);
    this.say(SHOVE_LINES[Math.floor(Math.random() * SHOVE_LINES.length)](target.name));
  }
}
