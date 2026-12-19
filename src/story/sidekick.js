import { count } from '../core/achievements.js';
import * as THREE from 'three';
import { sfx } from '../core/sound.js';
import { difficulty } from '../core/settings.js';

// Marcy, your back-to-back desk neighbor ("technically I'm your emotional
// support coworker"), comes along for chapter 1. She joins after Dale's
// briefing, suits up when you do (so the goob never gets her), follows you
// around, shoves infected coworkers off you during the outbreak, and has
// something to say about how it's going. Talk to her for a hint.
//
// In chapter 2 she's at her desk that night too (she got a letter of her
// own), and comes down to B3 with you for the rescue. The guards never notice
// her (being forgettable is how she dodged the rotation), and she can make a
// noise to turn the nearest guard away from you (distract: X).
//
// What else she does depends on the difficulty (settings.js, marcy): on
// Easy, all of it; on Normal, banter, talk options and warnings; on Hard,
// none of it.
//   banter  she reacts to what you do (standing around, getting hit, a full
//           tank, an upgrade, sneaking right past a guard)
//   talk    talking to her offers options: a tip, a chat, wait here /
//           follow me, and (Easy, while the bins go in) taking a bin
//   warn    she calls out infected (or a guard) coming up behind you
//   doors   she holds the elevator for you when you're heading for it
//   bins    she wheels a biohazard bin to the freezer for you
//
// She's still one of the cast (so doors, crowds and talking all work as
// usual); Chapter1 leaves her out of the outbreak and the cure count.

const NAME = 'Marcy';
// Chapter 1: following you, except before the briefing's over and the ending.
const NOT_FOLLOWING = new Set(['MORNING', 'INTRO', 'BRIEFING', 'EPILOGUE']);
// Chapter 2: the rescue (part 1). Before it she's at her desk; at its ending
// she's with the people you rescued; after that she's gone home.
const CH2_FOLLOWING = new Set(['C2_INFILTRATE', 'C2_RIDE', 'C2_KEYCARD', 'C2_CONTROL', 'C2_CURE', 'C2_FUSES', 'C2_WING', 'C2_ISOLATION', 'C2_LEAVE']);
const CH2_PRESENT = new Set(['C2_LETTER', 'C2_END']);
const DISTRACT = {
  range: 16,       // meters from you: guards she can reach with a noise
  every: 12,       // seconds between distractions
  away: 4,         // meters past the guard (away from you) where the noise is
};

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
// Chapter 2: she's at her desk too, with a letter of her own.
const INTRO_2 = [
  { speaker: NAME, text: 'Champ? Oh thank goodness. I thought you were a guard. Or a goob. Or a goob guard.' },
  { speaker: NAME, text: 'I got a letter too. Mine just said: \u201cBring Champ.\u201d So. Here I am, bringing you.' },
  { speaker: 'Champ', text: 'They’ve got guards down there, Marcy.' },
  { speaker: NAME, text: 'Guards never notice me. Nobody notices me. It’s how I never made Employee of the Month. I can make a noise to turn one around, though. Just say when.' },
];
const DISTRACT_LINES = [
  (n) => `*clatter* Over here, ${n}! ...No, not you. Turn around.`,
  (n) => `I rolled a coin past ${n}. Go, go!`,
  (n) => `*cough* ${n}’s looking the other way. Move!`,
  (n) => `Psst. ${n}. Was that a rat? It was a rat.`,
];
const NO_GUARD = 'No guard close enough for me to distract.';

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
  C2_INFILTRATE: ['Stairs down to B1, then the north wall past the server room. Code 4-2-7-9. I memorized it. I memorize everything. It’s a problem.'],
  C2_RIDE: ['Going down. There is no B2. I checked the buttons. Twice.'],
  C2_KEYCARD: [
    'Security office, west end of the corridor. Press X and I’ll turn the nearest guard around.',
    'Crouch and they only see half as far. I don’t need to. Nobody sees me at all.',
    'Somebody’s supposed to have left boots in the staff lockers. Quiet ones. Just saying.',
  ],
  C2_CONTROL: [
    'There’s a guard in the control room covered in goob. Blasting won’t work on him. Get behind him and spray, or I distract him and you sneak.',
    'The guard break room’s next to the control room. I bet they keep the good antidote in there.',
  ],
  C2_CURE: ['Two of them came out green. Spray them. Gently. They’ve had a week.'],
  C2_FUSES: ['Three fuses, three rooms. I’ll carry the moral support.'],
  C2_WING: ['Cameras. They can’t see me, but they can see you. Crouch behind the crates.'],
  C2_ISOLATION: ['Raj and Bev need the spray. I’ll keep them company. From over here.'],
  C2_LEAVE: ['Everyone to the lobby, then up. I’m counting heads. I’m very good at counting heads.'],
};

// Something to say once, when the story gets there.
// (Chapter 2 too.)
const ON_STATE_2 = {
  C2_KEYCARD: 'B3. It smells like floor polish and regret. Keycard first. Press X if a guard’s in the way.',
  C2_CONTROL: 'Keycard! Control room’s at the far end. Careful: the one in there is soaked.',
  C2_CURE: 'The cells are open! Two of them don’t look right. Antidote!',
  C2_LEAVE: 'That’s everyone. Lobby, then up. I’m not staying down here a second longer.',
};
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

// ---------- Reacting, talking, helping (by difficulty: see above) ----------
const opts = () => difficulty().marcy ?? {};
const BANTER = {
  idle: [
    'Are we... waiting for something? I can wait. I’m great at waiting.',
    'Champ? You okay? You’ve been staring at that wall for a while.',
    'I’ll just stand here and look heroic, then.',
  ],
  hit: [
    'Ow! Are you okay? That looked like it hurt the suit.',
    'Champ! Watch your back!',
    'That’s going to leave a mark. On the suit. Hopefully only the suit.',
    'Step back, blast, THEN spray. We talked about this.',
  ],
  full: [
    'Tank’s full! Bin time.',
    'That thing’s sloshing. Find a yellow bin.',
    'Full tank. I’d offer to carry it but, you know. Goob.',
  ],
  upgrade: [
    'Ooh, shiny. Look at you, all upgraded.',
    'Finders keepers. That’s company policy now. I just made it company policy.',
    'Nice find! I’m writing that down. I write everything down.',
  ],
  sneak: [
    'Smooth. He didn’t even blink.',
    'You walked right past him! I’m so proud I could scream. I won’t.',
    'Ninja. Office ninja. Put it on a mug.',
  ],
};
// Seconds before she says another line of the same kind.
const BANTER_GAP = { idle: 60, hit: 14, full: 25, upgrade: 0, sneak: 25 };
const IDLE_AFTER = 30; // seconds standing still before she says something

const GREETS = ['What’s up?', 'Need something?', 'I’m listening. I’m always listening. That came out wrong.'];
const ASK_TIP = 'Any tips?';
const ASK_CHAT = 'How are you holding up?';
const ASK_WAIT = 'Wait here.';
const ASK_FOLLOW = 'Come on, follow me.';
const ASK_BIN = 'Could you take a bin to the freezer?';
// Small talk, a different topic each time.
const CHAT = [
  ['Honestly? Terrified. But in a fun way. Like a roller coaster made of goob.'],
  ['Did you know Dale has a label maker? He labelled the label maker.', 'I keep thinking about that.'],
  ['Kevin owes me twelve dollars. If he’s still green when we cure him, I’m adding interest.'],
  ['I applied for Employee of the Month four times. Now I’m very, very glad I never won.'],
  ['My plant is on my desk. Alone. In the dark. With the goob. I’m trying not to think about it.'],
  ['When this is over, I’m taking a personal day. Maybe a personal year.'],
  ['You know what the worst part is? I still have to do my timesheet for today.'],
];
const WAIT_LINE = 'I’ll be right here. Don’t forget me. People forget me.';
const FOLLOW_LINE = 'Right behind you.';
const BIN_LINE = 'One shopping cart of regret, coming up. I’ll meet you after.';
const BIN_DONE = 'Bin’s in the freezer! Teamwork.';
const BIN_GIVE_UP = 'That bin did NOT want to go in the freezer. It’s in now. Don’t ask.';
const HOLD_LINE = 'I’ve got the elevator! Come on!';
const BEHIND = [
  (n) => `Behind you! ${n}!`,
  (n) => `Champ, ${n}’s right behind you!`,
  (n) => `Turn around! ${n}!`,
];
const GUARD_BEHIND = (n) => `Flashlight behind you! It’s ${n}!`;
const WARN = { range: 6, guardRange: 9, same: 20 }; // same: seconds before warning about the same one again
const HOLD = { range: 10, keep: 16, sprint: 7, most: 15 }; // meters from the doors: heading for it / gave up on it; her speed getting there; seconds she'll hold it
const BIN = { timeout: 75, replan: 1, reach: 1.1, ahead: 0.85 };
// Where she wheels a bin to: the middle of the freezer (1F loading dock).
const FREEZER_SPOT = { x: 33.5, y: 0, z: 20.5 };
// ... in through its door (the walking routes don't go inside it).
const FREEZER_DOOR = { x: 29.6, y: 0, z: 20.5 };

// ?report: log what she does (testing).
const REPORT = new URLSearchParams(location.search).has('report');
const tmpOrigin = new THREE.Vector3();
const tmpDir = new THREE.Vector3();

export class Sidekick {
  constructor({ ch1, cast, player, hud, dialogue, collision }) {
    Object.assign(this, { ch1, cast, player, hud, dialogue, collision });
    this.npc = cast.all.find((n) => n.name === NAME);
    this.joined = false;
    this.place = null; // 'follow' | 'present' | 'home' | 'away' (see placeFor)
    this.token = null;
    this.distractIn = 0;
    this.lastState = null;
    this.replanIn = 0;
    this.lostFor = 0;
    this.shoveIn = SHOVE.every;
    this.barkIn = 0;
    this.warnedSuit = false;
    this.warnedTough = false;
    this.side = 1; // which side of you she walks on (1 right, -1 left)
    this.reactIn = {};
    this.idleFor = 0;
    this.wasFull = false;
    this.nearGuards = new Map(); // guard -> highest suspicion while you were close
    this.chatIndex = 0;
    this.waiting = false;
    this.errand = null; // { bin, phase: 'fetch' | 'push', t, replanIn }
    this.holding = null; // the elevator she's holding for you
    this.approaching = null; // ... or on her way to hold
    this.heldFor = 0;
    this.warnIn = 0;
    this.warned = new Map(); // who she last warned you about -> when (seconds of play)
    this.clock = 0;
    // (She holds whichever elevator she's at: see watchElevators.)
    for (const e of this.elevators) e.holdOpen = (el) => this.holding === el;
  }

  get elevators() {
    const w = this.ch1.world;
    return [w.elevator, w.secretElevator, w.gantryElevator].filter(Boolean);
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

  // Chapter 2: you read the letter, and she pipes up from her desk.
  async introduce2() {
    const npc = this.npc;
    const ch1 = this.ch1;
    const token = ch1.token;
    npc.talking = true;
    this.player.lookTarget = npc.headPoint;
    await this.dialogue.play(INTRO_2);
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
    this.waiting = false;
    this.cancelErrand();
    this.holding = null;
  }

  // Back to her desk (a new game, the ending, chapter 2).
  release() {
    this.place = null;
    if (!this.joined) return;
    this.joined = false;
    this.cancelErrand();
    this.holding = null;
    this.waiting = false;
    this.npc.reset();
    this.npc.person.setSuited(false);
    this.hud.bark(null);
  }

  // Where she should be now: following you, present (at her desk, or with
  // the people you rescued), home (chapter 1: at her desk, not following) or
  // away (chapter 2, once the rescue's over: hidden).
  placeFor() {
    const { chapter, state } = this.ch1;
    if (chapter === 1) return NOT_FOLLOWING.has(state) ? 'home' : 'follow';
    if (CH2_FOLLOWING.has(state)) return 'follow';
    if (CH2_PRESENT.has(state)) return 'present';
    return 'away';
  }

  get following() {
    return this.placeFor() === 'follow';
  }

  // Seen, and solid (chapter 2 hides the office's people).
  show(on) {
    const npc = this.npc;
    npc.person.root.visible = on;
    npc.collider.enabled = on;
    npc.frozen = !on;
  }

  update(dt, input, active) {
    const place = this.placeFor();
    if (place !== this.place) {
      const from = this.place;
      this.place = place;
      if (place === 'follow') {
        this.join();
        this.show(true);
        // (Joining from afar, a skip or a checkpoint: straight to your side.)
        const d = this.npc.pos.distanceTo(this.player.pos);
        if (d > 12 || Math.abs(this.npc.pos.y - this.player.pos.y) > 2) this.warp(this.slot());
      } else if (place === 'present') {
        // (Leaving the rescue for its ending: she stays where she is, with
        // everyone. Otherwise: at her desk.)
        if (from !== 'follow') { this.release(); this.place = place; }
        this.joined = false;
        this.npc.path = null;
        this.show(true);
      } else {
        this.release();
        this.place = place;
        if (place === 'away') this.show(false);
      }
    }
    if (place === 'present') {
      this.show(true); // (chapter 2 hides everyone else)
      return;
    }
    if (place !== 'follow') return;
    const npc = this.npc;
    if (this.ch1.chapter === 2) this.show(true);
    // A checkpoint loaded, or a retry: catch up with you.
    if (this.token !== this.ch1.token) {
      this.token = this.ch1.token;
      this.cancelErrand();
      this.waiting = false;
      this.holding = null;
      this.nearGuards.clear();
      if (this.lastState !== null) this.warp(this.slot());
    }
    npc.person.setSuited(this.player.suited);
    if (this.dialogue.active) this.hud.bark(null);
    this.barkIn -= dt;
    this.onStateChange();
    this.watchSuit();
    this.watchTough();
    this.distractIn -= dt;
    this.watchBanter(dt);
    if (this.ch1.busy) return;
    if (active && input?.wasPressed('KeyX') && this.ch1.chapter === 2) this.distract();
    this.watchBack(dt);
    if (this.errand) {
      this.updateErrand(dt);
      return;
    }
    if (this.watchElevators(dt)) return;
    if (this.waiting) {
      this.npc.path = null;
      this.guard(dt);
      return;
    }
    this.follow(dt);
    this.guard(dt);
  }

  // Chapter 2: make a noise to turn the nearest guard (within reach of you)
  // away from you for a few seconds.
  distract() {
    if (this.distractIn > 0) {
      this.hud.toast(`Marcy needs a moment (${Math.ceil(this.distractIn)} s).`, 1.5);
      return;
    }
    const p = this.player.pos;
    let best = null;
    let bestD = DISTRACT.range;
    for (const g of this.ch1.ch2.guards) {
      if (!g.active || g.out > 0 || g.curedNow || Math.abs(g.pos.y - p.y) > 2) continue;
      const d = Math.hypot(g.pos.x - p.x, g.pos.z - p.z);
      if (d < bestD) {
        bestD = d;
        best = g;
      }
    }
    if (!best) {
      this.say(NO_GUARD, true);
      return;
    }
    // The noise is past the guard, on the far side from you.
    const ax = best.pos.x - p.x;
    const az = best.pos.z - p.z;
    const len = Math.hypot(ax, az) || 1;
    const point = { x: best.pos.x + (ax / len) * DISTRACT.away, z: best.pos.z + (az / len) * DISTRACT.away };
    if (!best.distract(point)) return;
    this.distractIn = DISTRACT.every;
    count('distract');
    sfx.keys();
    const name = best.name.replace(/^Guard /, '');
    this.say(DISTRACT_LINES[Math.floor(Math.random() * DISTRACT_LINES.length)](name), true);
    if (REPORT) console.log(`[report] Marcy distracted ${best.name}`);
  }

  // A new objective: something to say, and new hints.
  onStateChange() {
    const state = this.ch1.state;
    if (state === this.lastState) return;
    const first = this.lastState === null; // (just joined: a checkpoint, a skip)
    this.lastState = state;
    this.npc.lines = [...(HINTS[state] ?? ['Right behind you.'])];
    this.npc.lineIndex = 0;
    const line = ON_STATE[state] ?? ON_STATE_2[state];
    if (!first && line) this.say(line, true);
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

  // ---------- Reacting ----------

  // Something happened (kind: a BANTER key). On Easy and Normal.
  react(kind) {
    if (!opts().banter || !this.joined || this.place !== 'follow') return;
    if ((this.reactIn[kind] ?? 0) > 0) return;
    const lines = BANTER[kind];
    this.reactIn[kind] = BANTER_GAP[kind] ?? 20;
    this.say(lines[Math.floor(Math.random() * lines.length)], kind === 'upgrade');
  }

  // Standing around, a full tank, slipping past a guard.
  watchBanter(dt) {
    for (const k of Object.keys(this.reactIn)) this.reactIn[k] -= dt;
    if (!opts().banter) return;
    const still = this.player.vel.lengthSq() < 0.04 && !this.dialogue.active && !this.ch1.busy && !this.ch1.reader?.active;
    this.idleFor = still ? this.idleFor + dt : 0;
    if (this.idleFor > IDLE_AFTER) {
      this.idleFor = 0;
      this.react('idle');
    }
    const vac = this.ch1.vacuum;
    const full = !!vac?.equipped && vac.full;
    if (full && !this.wasFull) this.react('full');
    this.wasFull = full;
    // Close to a guard (chapter 2) and away again without him noticing much.
    if (this.ch1.chapter !== 2) return;
    const p = this.player.pos;
    for (const g of this.ch1.ch2.guards) {
      if (!g.active || g.out > 0 || g.curedNow || Math.abs(g.pos.y - p.y) > 2) {
        this.nearGuards.delete(g);
        continue;
      }
      const d = Math.hypot(g.pos.x - p.x, g.pos.z - p.z);
      if (d < 3.5) this.nearGuards.set(g, Math.max(this.nearGuards.get(g) ?? 0, g.suspicion));
      else if (d > 6 && this.nearGuards.has(g)) {
        if (this.nearGuards.get(g) < 0.5) this.react('sneak');
        this.nearGuards.delete(g);
      }
    }
  }

  // Infected (or a guard who's onto you) coming up behind you.
  watchBack(dt) {
    this.warnIn -= dt;
    this.clock += dt;
    if (!opts().warn || this.warnIn > 0) return;
    const fresh = (o) => this.clock - (this.warned.get(o) ?? -Infinity) > WARN.same;
    const p = this.player.pos;
    const fx = -Math.sin(this.player.yaw);
    const fz = -Math.cos(this.player.yaw);
    const behind = (o, range) => {
      const dx = o.pos.x - p.x;
      const dz = o.pos.z - p.z;
      const d = Math.hypot(dx, dz);
      return Math.abs(o.pos.y - p.y) < 1 && d < range && d > 0.3 && (dx * fx + dz * fz) / d < -0.2;
    };
    if (this.ch1.hostile) {
      for (const o of this.cast.all) {
        if (!o.infected || !o.person.root.visible || !o.brain) continue;
        if (o.brain.state !== 'chase' && o.brain.state !== 'windup') continue;
        if (!behind(o, WARN.range) || !fresh(o)) continue;
        this.warnIn = opts().warnEvery;
        this.warned.set(o, this.clock);
        this.say(BEHIND[Math.floor(Math.random() * BEHIND.length)](o.name), true);
        if (REPORT) console.log(`[report] Marcy warns: ${o.name} behind you`);
        return;
      }
    }
    if (this.ch1.chapter === 2) {
      for (const g of this.ch1.ch2.guards) {
        if (!g.active || g.out > 0 || g.curedNow || g.suspicion < 0.25 || !behind(g, WARN.guardRange) || !fresh(g)) continue;
        this.warnIn = opts().warnEvery;
        this.warned.set(g, this.clock);
        this.say(GUARD_BEHIND(g.name.replace(/^Guard /, '')), true);
        if (REPORT) console.log(`[report] Marcy warns: ${g.name} behind you`);
        return;
      }
    }
  }

  // ---------- Talking (Easy and Normal) ----------

  canTalk() {
    return !!opts().talk && this.joined && this.place === 'follow' && !this.errand;
  }

  async talk() {
    const npc = this.npc;
    const ch1 = this.ch1;
    const token = ch1.token;
    npc.talking = true;
    npc.path = null;
    this.player.lookTarget = npc.headPoint;
    const asks = [ASK_TIP, ASK_CHAT, this.waiting ? ASK_FOLLOW : ASK_WAIT];
    const bin = opts().bins && ch1.state === 'SECURE' ? this.binToTake() : null;
    if (bin) asks.push(ASK_BIN);
    const greet = GREETS[Math.floor(Math.random() * GREETS.length)];
    const pick = await this.dialogue.play([{ speaker: NAME, text: greet }], asks);
    if (token !== ch1.token) return;
    const ask = asks[pick];
    let reply;
    if (ask === ASK_TIP) reply = [npc.nextLine()];
    else if (ask === ASK_CHAT) reply = CHAT[this.chatIndex++ % CHAT.length];
    else if (ask === ASK_WAIT) {
      this.waiting = true;
      reply = [WAIT_LINE];
    } else if (ask === ASK_FOLLOW) {
      this.waiting = false;
      reply = [FOLLOW_LINE];
    } else if (ask === ASK_BIN) {
      reply = [BIN_LINE];
    }
    await this.dialogue.play(reply.map((text) => ({ speaker: NAME, text })));
    if (token !== ch1.token) return;
    npc.talking = false;
    this.player.lookTarget = null;
    if (ask === ASK_BIN) this.startErrand(bin);
    if (REPORT) console.log(`[report] Marcy talk: ${ask}${this.waiting ? ' (waiting)' : ''}`);
  }

  // ---------- Taking a bin to the freezer (Easy) ----------

  // The nearest bin that still needs to go in (not one you're pushing).
  binToTake() {
    const h = this.ch1.hauler;
    const me = this.npc.pos;
    let best = null;
    let bestD = Infinity;
    for (const b of h.bins) {
      if (b.loaded || b === h.carried || b === h.towed) continue;
      const p = b.group.position;
      const d = Math.hypot(p.x - me.x, p.z - me.z) + Math.abs(p.y - me.y) * 6;
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  startErrand(bin) {
    if (!bin) return;
    this.waiting = false;
    this.errand = { bin, phase: 'fetch', t: 0, replanIn: 0 };
    this.npc.speed = JOG;
    if (REPORT) console.log(`[report] Marcy fetches a bin at ${bin.group.position.x.toFixed(1)}, ${bin.group.position.y.toFixed(1)}, ${bin.group.position.z.toFixed(1)}`);
  }

  cancelErrand() {
    const e = this.errand;
    if (!e) return;
    this.errand = null;
    const h = this.ch1.hauler;
    if (h.towed === e.bin) {
      h.towed = null;
      const p = e.bin.group.position;
      if (!e.bin.loaded) h.place(e.bin, p.x, p.y, p.z);
    }
  }

  // Along the walking routes to target, then on through `then` (points).
  walkTo(target, then = []) {
    const npc = this.npc;
    const nav = npc.env?.nav;
    const route = nav ? nav.path(nav.nearest(npc.pos), nav.nearest(target), true) ?? [] : [];
    // (No route to another floor: don't wander off in a straight line.)
    if (!route.length && Math.abs(target.y - npc.pos.y) > 1) return;
    npc.walkPath([...route.slice(1), target, ...then]);
  }

  updateErrand(dt) {
    const e = this.errand;
    const npc = this.npc;
    const h = this.ch1.hauler;
    const bin = e.bin;
    e.t += dt;
    // You took it yourself, or it's in already.
    if (bin.loaded || h.carried === bin || this.ch1.state !== 'SECURE') {
      this.cancelErrand();
      return;
    }
    // Stuck somewhere: it goes in anyway (out of sight is out of mind).
    if (e.t > BIN.timeout) {
      h.towed = null;
      this.errand = null;
      h.load(bin);
      this.say(BIN_GIVE_UP, true);
      this.warp(this.slot());
      if (REPORT) console.log('[report] Marcy gave up and loaded the bin');
      return;
    }
    npc.speed = e.phase === 'fetch' ? JOG : WALK;
    const bp = bin.group.position;
    // Between floors: she takes the main elevator (the walking routes stay
    // on one floor), so from its landing she comes out on the floor she wants.
    if (e.landing && Math.hypot(npc.pos.x - e.landing.x, npc.pos.z - e.landing.z) < 0.9) {
      const to = this.landingAt(e.landing.toY);
      e.landing = null;
      e.replanIn = 0;
      this.warp(to);
      if (e.phase === 'push') {
        bp.set(to.x, to.y, to.z - BIN.ahead);
      }
      return;
    }
    if (e.phase === 'fetch') {
      const near = Math.abs(bp.y - npc.pos.y) < 1 && Math.hypot(bp.x - npc.pos.x, bp.z - npc.pos.z) < BIN.reach;
      if (near) {
        e.phase = 'push';
        e.replanIn = 0;
        h.towed = bin;
        bin.collider.enabled = false;
        sfx.bin(bp);
      } else {
        e.replanIn -= dt;
        if (!npc.path && e.replanIn <= 0) {
          e.replanIn = BIN.replan;
          this.travel(e, { x: bp.x, y: bp.y, z: bp.z });
        }
        return;
      }
    }
    // Pushing: it rolls along in front of her.
    const fx = Math.sin(npc.yaw);
    const fz = Math.cos(npc.yaw);
    bp.x += (npc.pos.x + fx * BIN.ahead - bp.x) * Math.min(1, dt * 12);
    bp.z += (npc.pos.z + fz * BIN.ahead - bp.z) * Math.min(1, dt * 12);
    bp.y = npc.pos.y;
    bin.group.rotation.y += dt * 1.5;
    if (h.inFreezer(bp)) {
      h.towed = null;
      this.errand = null;
      h.load(bin);
      this.say(BIN_DONE, true);
      if (REPORT) console.log('[report] Marcy loaded a bin');
      return;
    }
    e.replanIn -= dt;
    if (!npc.path && e.replanIn <= 0) {
      e.replanIn = BIN.replan;
      this.travel(e, FREEZER_DOOR, [FREEZER_SPOT]);
    }
  }

  // Where you wait for the main elevator, on the floor at height y.
  landingAt(y) {
    const el = this.ch1.world.elevator;
    let fy = el.floors[0];
    for (const f of el.floors) if (Math.abs(f - y) < Math.abs(fy - y)) fy = f;
    const { doorAt, doorZ, z0, z1 } = el.def;
    const out = Math.abs(doorZ - z0) < Math.abs(doorZ - z1) ? -1 : 1;
    return new THREE.Vector3(doorAt, fy, doorZ + out * 1.1);
  }

  // Walk to target: straight there on this floor, or by the elevator.
  travel(e, target, then = []) {
    const npc = this.npc;
    if (Math.abs(target.y - npc.pos.y) < 1) {
      e.landing = null;
      this.walkTo(target, then);
      return;
    }
    const here = this.landingAt(npc.pos.y);
    e.landing = { x: here.x, z: here.z, toY: target.y };
    this.walkTo(here);
  }

  // ---------- Holding the elevator (Easy) ----------

  // Heading for an elevator that's open (or opening) on your floor? She gets
  // into its doorway first and holds it until you're in. True while she's
  // on it (so she doesn't follow).
  watchElevators(dt) {
    if (!opts().doors || this.waiting) {
      this.holding = null;
      this.approaching = null;
      return false;
    }
    const p = this.player.pos;
    const v = this.player.vel;
    const speed = Math.hypot(v.x, v.z);
    let best = null;
    for (const e of this.elevators) {
      if (e.phase === 'moving' || e.phase === 'closed' || e.locked || e.jammed) continue;
      const fy = e.floors[e.current];
      if (Math.abs(p.y - fy) > 1 || Math.abs(this.npc.pos.y - fy) > 1) continue;
      const { x0, x1, z0, z1, doorAt, doorZ } = e.def;
      if (p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1) continue; // (you're in)
      const out = Math.abs(doorZ - z0) < Math.abs(doorZ - z1) ? -1 : 1;
      const door = { x: doorAt, z: doorZ + out * 0.9 };
      const dx = door.x - p.x;
      const dz = door.z - p.z;
      const d = Math.hypot(dx, dz);
      const heading = speed > 0.5 && (dx * v.x + dz * v.z) / (d * speed) > 0.7;
      const keep = (this.holding === e || this.approaching === e) && d < HOLD.keep && this.heldFor < HOLD.most;
      if (!keep && !(heading && d < HOLD.range)) continue;
      best = { e, fy, spot: { x: doorAt + 0.45, y: fy, z: doorZ - out * 0.3 } };
    }
    if (!best) {
      if (this.holding || this.approaching) this.npc.path = null;
      this.holding = null;
      this.approaching = null;
      this.heldFor = 0;
      return false;
    }
    const npc = this.npc;
    const d = Math.hypot(npc.pos.x - best.spot.x, npc.pos.z - best.spot.z);
    this.heldFor += dt;
    if (d < 0.5) {
      if (this.holding !== best.e) {
        this.holding = best.e;
        this.say(HOLD_LINE, true);
        if (REPORT) console.log('[report] Marcy holds the elevator');
      }
      npc.path = null;
      return true;
    }
    npc.speed = HOLD.sprint;
    // (Dropping whatever path she was on: straight for the doors.)
    if (this.approaching !== best.e || !npc.path) this.walkTo(best.spot);
    this.approaching = best.e;
    return true;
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
