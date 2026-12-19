import * as THREE from 'three';
import { sfx } from '../core/sound.js';

export const VACUUM = {
  capacity: 45,      // liters in the tank
  range: 4,          // meters
  coneDegrees: 28,   // half-angle of the suction cone
  rate: 6,           // liters per second at close range
  blowRange: 3.8,    // meters
  blowDegrees: 38,   // half-angle of the blast
  blowCooldown: 1.0, // seconds between blasts
  xlCapacity: 70,    // with the XL tank
  turbo: 1.6,        // suction with the turbo nozzle
  turboRange: 1.25,  // ... and reach
};

const PUFFS = 48;

// The containment vacuum.
// Left mouse (hold): suck up goob in front of you into the tank.
// Right mouse (click): blast of air that knocks back and stuns infected.
export class Vacuum {
  constructor({ viewmodel, hud, scene, collision, sightIgnore }) {
    this.viewmodel = viewmodel;
    this.hud = hud;
    this.collision = collision;
    this.sightIgnore = sightIgnore;
    this.equipped = false;
    this.tank = 0;
    this.sucking = false;
    // How much goob is going in right now, 0 to 1 (for the motor's sound).
    this.load = 0;
    this.noisy = 0; // seconds the vacuum stays audible to infected after use
    this.cooldown = 0;
    this.nozzleWorld = new THREE.Vector3(); // where sucked-up goob flies to
    this.fullWarned = false;
    this.clearUpgrades();

    this.puffs = [];
    this.puffMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.12, 0.12, 0.12),
      new THREE.MeshBasicMaterial({ color: 0xe8f0e8, transparent: true, opacity: 0.55, depthWrite: false }),
      PUFFS
    );
    this.puffMesh.frustumCulled = false;
    this.puffMesh.count = 0;
    scene.add(this.puffMesh);
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
  }

  reset() {
    this.equip(false);
    this.clearUpgrades();
    this.tank = 0;
    this.cooldown = 0;
    this.puffs.length = 0;
  }

  // Hidden upgrades you can find in chapter 1 (see Chapter1's UPGRADES):
  // 'tank' (an XL tank) and 'nozzle' (a turbo nozzle: stronger and longer).
  clearUpgrades() {
    this.upgrades = new Set();
    this.capacity = VACUUM.capacity;
    this.rate = VACUUM.rate;
    this.range = VACUUM.range;
  }

  upgrade(kind) {
    this.upgrades.add(kind);
    if (kind === 'tank') this.capacity = VACUUM.xlCapacity;
    if (kind === 'nozzle') {
      this.rate = VACUUM.rate * VACUUM.turbo;
      this.range = VACUUM.range * VACUUM.turboRange;
    }
  }

  equip(on) {
    this.equipped = on;
    this.viewmodel.vacuum.visible = on;
  }

  get full() {
    return !this.infinite && this.tank >= this.capacity - 1e-3;
  }

  // Empty the tank; returns how much was in it.
  empty() {
    const amount = this.tank;
    this.tank = 0;
    this.fullWarned = false;
    return amount;
  }

  update(dt, input, active, camera, player, goob, targets) {
    this.sucking = false;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.noisy = Math.max(0, this.noisy - dt);
    this.updatePuffs(dt);
    if (!this.equipped) return;

    const forward = camera.getWorldDirection(new THREE.Vector3());
    const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
    const down = new THREE.Vector3().crossVectors(right, forward).normalize().negate();
    this.nozzleWorld.copy(camera.position).addScaledVector(forward, 0.7).addScaledVector(right, 0.15).addScaledVector(down, 0.25);

    if (active && input.wasPressed('Mouse2') && this.cooldown <= 0) this.blow(camera.position, forward, targets);

    const trigger = active && input.down('Mouse0');
    if (trigger && this.full) {
      if (!this.fullWarned) this.hud.toast('Tank full. Empty it into a biohazard bin.', 3);
      this.fullWarned = true;
    } else if (trigger) {
      this.sucking = true;
      this.noisy = 0.5;
      const removed = goob.suck(
        camera.position, forward, this.range, Math.cos(THREE.MathUtils.degToRad(VACUUM.coneDegrees)),
        this.rate, dt, this.infinite ? Infinity : this.capacity - this.tank, this.nozzleWorld,
      );
      this.load += ((removed > 0 ? 1 : 0) - this.load) * Math.min(1, dt * 8);
      // An infinite tank (debug) never fills, so never needs emptying.
      if (!this.infinite) this.tank = Math.min(this.capacity, this.tank + removed);
      // Just filled up: a slurp (and whoever's listening hears about it).
      if (this.full) {
        sfx.slurp();
        this.onFull?.();
      }
    }

    if (!this.sucking) this.load = 0;
    this.viewmodel.updateVacuum(dt, {
      tankLevel: this.tank / this.capacity,
      sucking: this.sucking,
      bob: player.bob,
      kick: this.cooldown / VACUUM.blowCooldown,
    });
  }

  // Knock back and stun every infected in the blast cone that the nozzle can see.
  blow(origin, forward, targets) {
    sfx.blast();
    this.cooldown = VACUUM.blowCooldown;
    this.noisy = 1;
    const cosCone = Math.cos(THREE.MathUtils.degToRad(VACUUM.blowDegrees));
    const flat = new THREE.Vector3(forward.x, 0, forward.z).normalize();
    for (const npc of targets) {
      if (!npc.brain) continue;
      const chest = new THREE.Vector3(npc.pos.x, npc.pos.y + 1.1, npc.pos.z);
      const to = chest.clone().sub(origin);
      const dist = to.length();
      if (dist > VACUUM.blowRange) continue;
      to.divideScalar(dist);
      if (to.dot(forward) < cosCone && dist > 1.2) continue;
      if (this.collision.raycast(origin, to, dist, this.sightIgnore) < dist) continue;
      const away = new THREE.Vector3(npc.pos.x - origin.x, 0, npc.pos.z - origin.z);
      if (away.lengthSq() < 1e-4) away.copy(flat);
      npc.brain.stun(away.normalize());
    }
    // A cloud of air shooting out of the nozzle.
    for (let i = 0; i < 16; i++) {
      if (this.puffs.length >= PUFFS) this.puffs.shift();
      const spread = new THREE.Vector3((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.6);
      const vel = forward.clone().add(spread).normalize().multiplyScalar(5 + Math.random() * 4);
      this.puffs.push({ pos: this.nozzleWorld.clone(), vel, life: 0.45 + Math.random() * 0.2, spin: Math.random() * 6 });
    }
  }

  updatePuffs(dt) {
    let n = 0;
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.puffs.splice(i, 1);
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(Math.exp(-4 * dt));
      p.spin += dt * 5;
    }
    for (const p of this.puffs) {
      const size = 0.6 + (0.65 - p.life) * 3;
      this.q.setFromAxisAngle(p.vel.clone().normalize(), p.spin);
      this.m.compose(p.pos, this.q, new THREE.Vector3(size, size, size));
      this.puffMesh.setMatrixAt(n++, this.m);
    }
    this.puffMesh.count = n;
    this.puffMesh.instanceMatrix.needsUpdate = true;
  }
}
