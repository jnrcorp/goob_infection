import * as THREE from 'three';
import { Person } from './person.js';
import { cureBurst } from '../render/bursts.js';
import { InfectedBrain, INFECTED, TOUGH } from './infectedBrain.js';

const WALK_SPEED = 1.3;
const TURN_RATE = 6;
const STEP = 0.45;
const RADIUS = 0.25;
const HEIGHT = 1.75;

const YIELD_DISTANCE = 1.1; // meters: someone this close ahead, wait
const YIELD_MAX = 3;        // seconds: then go anyway
const AVOID_AHEAD = 2.2;    // meters ahead to steer around people
const AVOID_WIDTH = 1.1;    // ... within this far either side of the way
const ROOM_CHECK = 0.1;  // seconds between measuring the room around them
const ROOM_RANGE = 1.2;  // meters: further than any arm reaches
// Getting nowhere: every PROGRESS_WINDOW seconds spent trying to walk, if
// they've covered less than PROGRESS_MIN of the distance they should have
// (pressed into a door frame, a corner, a knot of people), they step off the
// clearest way round for a moment, then carry on.
const PROGRESS_WINDOW = 0.5;
const PROGRESS_MIN = 0.25;
const DETOUR_TIME = 0.7;          // seconds walking the detour
const DETOUR_CLEAR = 1.0;         // meters of room wanted that way
const DETOUR_ANGLES = [0.6, 1.1, 1.6, 2.2, 2.8]; // radians off the way they want, tried both sides
const STUCK_TELEPORT = 4;         // windows without progress (2 s) before a walker skips to its waypoint
const MAKE_WAY_REACH = 1.3;       // meters: someone this close in front of a stuck walker steps aside
const MAKE_WAY_TIME = 0.8;        // seconds they spend stepping aside
const MAKE_WAY_SPEED = 1.2;       // m/s
const tmpBox = new Set();
const tmpOrigin = new THREE.Vector3();
const tmpDir = new THREE.Vector3();

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// A coworker: a Person plus simple behavior (sit, stand, patrol a route,
// or walk a one-off path), a collider, and a "Talk to" interaction.
// def: { name, look, x, y, z, yaw, mode: 'stand'|'sit'|'type'|'route', route?, lines? }
export class NPC {
  constructor(ctx, def) {
    const { scene, collision, interactions } = ctx;
    this.def = def;
    this.name = def.name;
    this.collision = collision;
    this.person = new Person({ seed: def.name, ...def.look });
    scene.add(this.person.root);
    this.pos = new THREE.Vector3();
    this.home = new THREE.Vector3();
    this.collider = collision.addBox(0, 0, 0, 0, 0, 0);
    this.onTalk = null;
    this.talkable = true;

    interactions.add({
      mesh: this.person.meshes,
      ignore: [this.collider],
      label: () => `Talk to ${this.name}`,
      enabled: () => this.talkable && !this.path && !!this.onTalk,
      use: () => this.onTalk(this),
    });
    this.reset();
  }

  reset() {
    const d = this.def;
    this.wanderBox = null;
    this.pos.set(d.x, d.y, d.z);
    this.yaw = d.yaw ?? 0;
    this.mode = d.mode ?? 'stand';
    this.lines = [...(d.lines ?? [])];
    this.lineIndex = 0;
    this.routeIndex = 0;
    this.pause = 0;
    this.path = null;
    this.onArrive = null;
    this.talking = false;
    this.talkable = true;
    this.cured = false;
    this.speed = WALK_SPEED;
    this.brain = null;
    this.person.action = null;
    this.person.setInfected(false);
    this.setTough(false);
  }

  // A tough infected (see TOUGH): bigger, faster, harder to stop and cure.
  setTough(on) {
    this.tough = on ? TOUGH : null;
    this.person.root.scale.setScalar(on ? TOUGH.scale : 1);
  }

  // Shared world info for infected behavior (set once by the cast).
  // { player, nav, collision, moveIgnore, sightIgnore, isHostile, isNoisy, onHit, attackers,
  //   canOpenDoors, openDoorsNear }
  setEnv(env) {
    this.env = env;
  }

  // Turned by the goob: stops talking, and from now on the infected brain
  // decides what to do (dazed at first, then hunting the player).
  infect() {
    this.mode = 'infected';
    this.cured = false;
    this.path = null;
    this.onArrive = null;
    this.talking = false;
    this.talkable = false;
    this.speed = INFECTED.wanderSpeed;
    this.home.copy(this.pos);
    this.pause = Math.random() * 2;
    this.person.setInfected(true);
    this.brain = new InfectedBrain(this, this.env);
  }

  // Walk with collision against the building and doors (not other people),
  // and follow the floor up and down steps and stairs.
  move(dx, dz) {
    const p = this.pos;
    const ignore = this.env.moveIgnore;
    const overlaps = (b) => p.x + RADIUS > b.minX && p.x - RADIUS < b.maxX && p.z + RADIUS > b.minZ && p.z - RADIUS < b.maxZ;
    for (const [axis, d] of [['x', dx], ['z', dz]]) {
      if (!d) continue;
      p[axis] += d;
      for (const b of this.collision.boxes) {
        if (!b.enabled || ignore.has(b) || !overlaps(b)) continue;
        if (b.maxY <= p.y + STEP || b.minY >= p.y + HEIGHT) continue;
        // Already inside before this step (a door shut on them): out the
        // shortest way, never through to the far side.
        p[axis] -= d;
        const wasInside = overlaps(b);
        p[axis] += d;
        if (wasInside) this.escape(b);
        else if (axis === 'x') p.x = d > 0 ? b.minX - RADIUS - 0.001 : b.maxX + RADIUS + 0.001;
        else p.z = d > 0 ? b.minZ - RADIUS - 0.001 : b.maxZ + RADIUS + 0.001;
      }
    }
    const ground = this.collision.groundAt(p.x, p.z, p.y, 0.15, STEP, ignore);
    if (ground > -Infinity) p.y = ground;
    // Cured people open doors normally; infected only on Hard, by shoving.
    if (this.cured || (this.infected && this.env.canOpenDoors?.())) this.env.openDoorsNear?.(this);
  }

  escape(b) {
    const p = this.pos;
    const options = [
      ['x', b.minX - RADIUS - 0.001], ['x', b.maxX + RADIUS + 0.001],
      ['z', b.minZ - RADIUS - 0.001], ['z', b.maxZ + RADIUS + 0.001],
    ];
    let best = options[0];
    for (const o of options) if (Math.abs(o[1] - p[o[0]]) < Math.abs(best[1] - p[best[0]])) best = o;
    p[best[0]] = best[1];
  }

  // Infected idle: short strolls around where they were infected.
  stepWander(dt) {
    if (!this.path) {
      this.pause -= dt;
      if (this.pause <= 0) this.wander();
      return false;
    }
    const t = this.path[this.pathIndex];
    const dx = t.x - this.pos.x;
    const dz = t.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) {
      this.arrive(this.path);
      return false;
    }
    const step = Math.min(dist, INFECTED.wanderSpeed * dt);
    this.move((dx / dist) * step, (dz / dist) * step);
    this.turnTowards(Math.atan2(dx, dz), dt);
    return true;
  }

  get infected() {
    return this.mode === 'infected';
  }

  // The antidote worked: back to normal, with some post-goob things to say.
  // They walk back to their usual spot (their desk, the break room, the
  // dock...) and pick up their normal routine: typing, sitting, laps.
  cure(lines) {
    cureBurst(this.pos);
    this.wanderBox = null;
    this.mode = 'returning';
    this.cured = true;
    this.brain = null;
    this.setTough(false);
    this.talkable = true;
    this.speed = WALK_SPEED;
    this.stuckFor = 0;
    this.person.action = null;
    this.person.setInfected(false);
    this.lines = [...lines];
    this.lineIndex = 0;

    const d = this.def;
    const home = new THREE.Vector3(d.x, d.y, d.z);
    const nav = this.env.nav;
    const route = nav.path(nav.nearest(this.pos), nav.nearest(home), true) ?? [];
    this.walkPath([...route, home], () => {
      this.pos.set(d.x, d.y, d.z);
      this.yaw = d.yaw ?? this.yaw;
      this.mode = d.mode ?? 'stand';
      this.routeIndex = 0;
      this.pause = 0;
    });
  }

  // Pick a nearby spot with a clear straight line to it.
  wander() {
    const a = Math.random() * Math.PI * 2;
    const r = 0.5 + Math.random() * 1.5;
    const target = { x: this.home.x + Math.cos(a) * r, z: this.home.z + Math.sin(a) * r };
    // (Kept inside an area, if there is one: the back of a cell, say.)
    const box = this.wanderBox;
    if (box) {
      target.x = Math.min(box.x1, Math.max(box.x0, target.x));
      target.z = Math.min(box.z1, Math.max(box.z0, target.z));
    }
    const from = new THREE.Vector3(this.pos.x, this.pos.y + 0.5, this.pos.z);
    const dir = new THREE.Vector3(target.x - this.pos.x, 0, target.z - this.pos.z);
    const dist = dir.length();
    dir.normalize();
    const clear = this.collision.raycast(from, dir, dist + RADIUS, new Set([this.collider])) >= dist + RADIUS;
    const rest = () => { this.pause = 2 + Math.random() * 4; };
    if (clear) {
      this.pause = 0;
      this.walkPath([target], rest);
    } else {
      rest();
    }
  }

  get seated() {
    return this.mode === 'sit' || this.mode === 'type';
  }

  // Head height, for the player camera to look at.
  get headPoint() {
    return { x: this.pos.x, y: this.pos.y + (this.seated ? 1.25 : 1.6), z: this.pos.z };
  }

  nextLine() {
    if (!this.lines.length) return '...';
    const line = this.lines[this.lineIndex % this.lines.length];
    this.lineIndex++;
    return line;
  }

  // Walk through the points in order, then call onArrive(npc).
  walkPath(points, onArrive = null) {
    this.path = points.map((p) => ({ x: p.x, z: p.z }));
    this.pathIndex = 0;
    this.onArrive = onArrive;
  }

  update(dt, player) {
    let moving = false;
    // frozen: a test option; hold: a story moment where everyone waits.
    const still = this.frozen || !!this.env?.hold?.();
    const targets = still ? null : this.brain ? null : this.path ?? (this.mode === 'route' ? this.def.route : null);
    if (this.brain && !still) moving = this.brain.update(dt);
    // Stepping aside for someone stuck behind them (askToMakeWay).
    if (this.makeWay && !still && !this.seated) {
      this.move(this.makeWay.x * MAKE_WAY_SPEED * dt, this.makeWay.z * MAKE_WAY_SPEED * dt);
      this.makeWay.time -= dt;
      if (this.makeWay.time <= 0) this.makeWay = null;
      moving = true;
    }

    if (targets && !this.talking) {
      if (this.pause > 0) {
        this.pause -= dt;
        this.resetProgress();
      } else {
        const index = this.path ? this.pathIndex : this.routeIndex;
        const t = targets[index];
        const dx = t.x - this.pos.x;
        const dz = t.z - this.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.05) {
          this.resetProgress();
          this.arrive(targets);
        } else if (this.blockedBy(player, dx, dz) || this.waitingBehind(dx, dz, dt)) {
          // Waiting on purpose isn't being stuck: trackProgress only counts
          // the time spent trying to walk. (Someone right at the edge of
          // waiting flips between the two every frame, and still gets
          // nowhere: that has to count.)
        } else {
          const step = Math.min(dist, this.speed * dt);
          if (this.cured) {
            // After the outbreak people walk with collision (and open doors),
            // curving around anyone near their way, and stepping round
            // whatever they're caught on (see trackProgress). Still getting
            // nowhere after several tries: skip to the waypoint.
            const [sx, sz] = this.detour ? [this.detour.x, this.detour.z] : this.steerAround(dx / dist, dz / dist, dist);
            this.move(sx * step, sz * step);
            if (this.trackProgress(dt, dx / dist, dz / dist, this.speed) >= STUCK_TELEPORT) {
              this.pos.set(t.x, this.pos.y, t.z);
              this.move(0, 0);
              this.resetProgress();
            }
          } else {
            this.pos.x += (dx / dist) * step;
            this.pos.z += (dz / dist) * step;
          }
          this.turnTowards(Math.atan2(dx, dz), dt);
          moving = true;
        }
      }
    }

    const person = this.person;
    person.headYaw = null;
    if (this.talking) {
      const toPlayer = Math.atan2(player.pos.x - this.pos.x, player.pos.z - this.pos.z);
      if (this.seated) person.headYaw = Math.max(-1.1, Math.min(1.1, wrapAngle(toPlayer - this.yaw)));
      else this.turnTowards(toPlayer, dt);
    }

    // How much room there is around them, so arms don't reach through walls.
    this.roomCheckIn = (this.roomCheckIn ?? Math.random() * ROOM_CHECK) - dt;
    if (this.roomCheckIn <= 0) {
      this.roomCheckIn = ROOM_CHECK;
      this.measureRoom();
    }

    person.pose = moving ? 'walk' : this.seated ? this.mode : 'stand';
    person.talking = this.talking;
    person.update(dt, this.brain?.state === 'chase' ? INFECTED.chaseSpeed * (this.tough?.speed ?? 1) : this.speed);
    this.syncBody();
  }

  // Model and collider follow pos and yaw (also after being pushed apart
  // from someone; see separate() in cast.js).
  syncBody() {
    this.person.root.position.copy(this.pos);
    this.person.root.rotation.y = this.yaw;
    const c = this.collider;
    c.minX = this.pos.x - RADIUS; c.maxX = this.pos.x + RADIUS;
    c.minZ = this.pos.z - RADIUS; c.maxZ = this.pos.z + RADIUS;
    c.minY = this.pos.y; c.maxY = this.pos.y + HEIGHT;
  }

  // Distance to the nearest wall or shut door in front and to each side, at
  // arm height (for the Person's reach; see Person.fitArms). Seated people
  // are at their desks, well away from walls.
  measureRoom() {
    const room = this.person.room;
    if (this.seated) {
      room.front = room.left = room.right = Infinity;
      return;
    }
    const origin = tmpOrigin.set(this.pos.x, this.pos.y + 1.2, this.pos.z);
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    room.front = this.collision.raycastWalls(origin, tmpDir.set(s, 0, c), ROOM_RANGE);
    room.right = this.collision.raycastWalls(origin, tmpDir.set(c, 0, -s), ROOM_RANGE);
    room.left = this.collision.raycastWalls(origin, tmpDir.set(-c, 0, s), ROOM_RANGE);
  }

  arrive(targets) {
    if (this.path) {
      this.pathIndex++;
      if (this.pathIndex >= this.path.length) {
        this.path = null;
        const done = this.onArrive;
        this.onArrive = null;
        done?.(this);
      }
    } else {
      this.routeIndex = (this.routeIndex + 1) % targets.length;
      this.pause = 1.5 + Math.random() * 2;
    }
  }

  // Called each frame they're trying to walk toward (wantX, wantZ) at speed.
  // Measures how far they actually get (after being shoved around by walls,
  // doors and other people, which a single blocked step doesn't show), and
  // starts a detour when they're getting nowhere. Returns how many windows in
  // a row they've been stuck.
  trackProgress(dt, wantX, wantZ, speed) {
    if (this.detour) {
      this.detour.time -= dt;
      if (this.detour.time <= 0) this.detour = null;
    }
    if (!this.progressFrom) this.progressFrom = this.pos.clone();
    this.progressTime = (this.progressTime ?? 0) + dt;
    if (this.progressTime < PROGRESS_WINDOW) return this.stuckWindows ?? 0;
    // Progress is how far they got the way they want to go: sliding back and
    // forth along a wall, or being shoved about in a crowd, doesn't count.
    const along = (this.pos.x - this.progressFrom.x) * wantX + (this.pos.z - this.progressFrom.z) * wantZ;
    const stuck = along < this.progressTime * speed * PROGRESS_MIN;
    this.progressFrom.copy(this.pos);
    this.progressTime = 0;
    if (!stuck) {
      this.stuckWindows = 0;
      return 0;
    }
    this.stuckWindows = (this.stuckWindows ?? 0) + 1;
    if (!this.detour) this.startDetour(wantX, wantZ);
    if (this.stuckWindows >= 2) this.askToMakeWay(wantX, wantZ);
    return this.stuckWindows;
  }

  // Still stuck: whoever's standing right in front (just outside a doorway,
  // say, with nowhere for us to step round them) moves aside, across our way
  // toward whichever side has more room, and a little ahead.
  askToMakeWay(wantX, wantZ) {
    tmpBox.clear();
    for (const o of this.env?.people?.() ?? []) {
      if (o === this || !o.person.root.visible || o.seated || o.frozen || o.talking || Math.abs(o.pos.y - this.pos.y) > 1) continue;
      const ox = o.pos.x - this.pos.x;
      const oz = o.pos.z - this.pos.z;
      const d = Math.hypot(ox, oz);
      if (d > MAKE_WAY_REACH || d < 1e-4 || (ox * wantX + oz * wantZ) / d < 0.4) continue;
      let side = ox * -wantZ + oz * wantX >= 0 ? 1 : -1; // the side of our way they're on
      tmpBox.clear();
      tmpBox.add(o.collider);
      const room = (s) => this.collision.raycast(tmpOrigin.set(o.pos.x, o.pos.y + 0.8, o.pos.z), tmpDir.set(-wantZ * s, 0, wantX * s), 2, tmpBox);
      if (room(-side) > room(side) + 0.3) side = -side;
      const x = -wantZ * side + wantX * 0.5;
      const z = wantX * side + wantZ * 0.5;
      const len = Math.hypot(x, z);
      o.makeWay = { x: x / len, z: z / len, time: MAKE_WAY_TIME };
    }
  }

  // Not walking any more (arrived, waiting, talking): start counting afresh.
  resetProgress() {
    this.progressFrom = null;
    this.progressTime = 0;
    this.stuckWindows = 0;
    this.detour = null;
  }

  // Pick a way round: off to one side of where they want to go, trying small
  // angles first and alternating which side goes first each time, so someone
  // stuck twice tries the other way. Room is measured at knee and chest height
  // against walls, doors, furniture and other people.
  startDetour(wantX, wantZ) {
    const base = Math.atan2(wantX, wantZ);
    this.detourSide = -(this.detourSide ?? 1);
    tmpBox.clear();
    tmpBox.add(this.collider);
    let best = null;
    for (const a of DETOUR_ANGLES) {
      for (const side of [this.detourSide, -this.detourSide]) {
        const yaw = base + a * side;
        const dir = tmpDir.set(Math.sin(yaw), 0, Math.cos(yaw));
        let room = Infinity;
        for (const h of [0.5, 1.2]) {
          tmpOrigin.set(this.pos.x, this.pos.y + h, this.pos.z);
          room = Math.min(room, this.collision.raycast(tmpOrigin, dir, DETOUR_CLEAR + 0.5, tmpBox));
        }
        if (!best || room > best.room + 0.05) best = { yaw, room };
        if (room >= DETOUR_CLEAR) {
          best = { yaw, room };
          break;
        }
      }
      if (best.room >= DETOUR_CLEAR) break;
    }
    this.detour = { x: Math.sin(best.yaw), z: Math.cos(best.yaw), time: DETOUR_TIME };
  }

  // Stop rather than walk into the player.
  // Bend the walking direction (dirX, dirZ) away from people close to the
  // way ahead, so walkers curve around them instead of brushing past.
  // Returns a unit direction.
  steerAround(dirX, dirZ, dist) {
    const people = this.env?.people?.();
    let x = dirX;
    let z = dirZ;
    for (const o of people ?? []) {
      if (o === this || !o.person.root.visible || Math.abs(o.pos.y - this.pos.y) > 1) continue;
      const ox = o.pos.x - this.pos.x;
      const oz = o.pos.z - this.pos.z;
      const along = ox * dirX + oz * dirZ;
      if (along <= 0 || along > Math.min(dist, AVOID_AHEAD)) continue; // behind, or past where we're going
      const side = ox * -dirZ + oz * dirX; // + = to our left
      const gap = Math.abs(side);
      if (gap > AVOID_WIDTH) continue;
      const push = (1 - gap / AVOID_WIDTH) * (1 - along / AVOID_AHEAD) * 1.6;
      const away = side >= 0 ? -1 : 1; // step to the other side
      x += -dirZ * away * push;
      z += dirX * away * push;
    }
    const len = Math.hypot(x, z) || 1;
    return [x / len, z / len];
  }

  // Walking somewhere and someone's right in front: wait for them to move on
  // instead of walking into them. Two people meeting head-on would wait for
  // each other forever, so the one with the lower name goes first, and
  // nobody waits more than a few seconds.
  waitingBehind(dx, dz, dt) {
    const people = this.env?.people?.();
    if (!people) return false;
    const len = Math.hypot(dx, dz) || 1;
    const ahead = people.find((o) => {
      if (o === this || !o.person.root.visible || Math.abs(o.pos.y - this.pos.y) > 1) return false;
      const ox = o.pos.x - this.pos.x;
      const oz = o.pos.z - this.pos.z;
      const d = Math.hypot(ox, oz);
      return d < YIELD_DISTANCE && (ox * dx + oz * dz) / (d * len) > 0.6;
    });
    const headOn = ahead && ahead.yieldingTo === this && this.name < ahead.name;
    if (!ahead || headOn || this.yieldTime > YIELD_MAX) {
      this.yieldingTo = null;
      if (!ahead) this.yieldTime = 0;
      return false;
    }
    this.yieldingTo = ahead;
    this.yieldTime = (this.yieldTime ?? 0) + dt;
    return true;
  }

  blockedBy(player, dx, dz) {
    if (Math.abs(player.pos.y - this.pos.y) > 1.5) return false;
    const px = player.pos.x - this.pos.x;
    const pz = player.pos.z - this.pos.z;
    return Math.hypot(px, pz) < 0.85 && px * dx + pz * dz > 0;
  }

  turnTowards(yaw, dt) {
    this.yaw += wrapAngle(yaw - this.yaw) * Math.min(1, TURN_RATE * dt);
  }
}
