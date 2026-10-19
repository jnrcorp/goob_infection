import * as THREE from 'three';
import { sfx } from '../core/sound.js';

const OPEN_SPEED = 1.5;    // fraction per second
const CLOSE_SPEED = 1.0;
const HOLD_OPEN = 1.2;     // seconds it stays open after the last person's gone
const SENSE_DEPTH = 2.2;   // meters out from the doors, either side, that it notices people
const FRAME = 0.04;        // panel frame thickness

// Automatic sliding glass doors (the front entrance): four glass panels in
// slim metal frames. The outer two never move; the middle two part from the
// center and slide behind them when someone comes near, from either side,
// then close again. A motor housing runs across the top.
//
// It stands in the world's list of doors, so it has a Door's shape: a
// `collider` that blocks the middle while it's shut (and goob, see
// GoobGraph), `isOpen`, `reset()`, `update()`. The wall runs along x.
// opts.senses(): the people who can set it off (besides the player).
export class AutoDoor {
  constructor({ scene, collision, materials }, { x, y, z, w, h = 2.2, label = 'automatic door' }, opts = {}) {
    Object.assign(this, { x, z, label, axis: 'x' });
    this.w = w;
    this.h = h;
    this.locked = null;
    this.override = null;
    this.senses = opts.senses ?? (() => []);
    this.open = 0;          // 0 shut .. 1 fully open
    this.target = 0;
    this.holdFor = 0;
    this.pivot = new THREE.Group(); // (for code that asks where a door is)
    this.pivot.position.set(x, y, z);
    scene.add(this.pivot);
    const pw = w / 4;
    this.pw = pw;
    const glass = materials.get('glass');
    const metal = materials.get('metal');
    const panel = () => {
      const g = new THREE.Group();
      const add = (geo, mat, px, py) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(px, py, 0);
        g.add(m);
      };
      add(new THREE.BoxGeometry(pw - FRAME * 2, h - FRAME * 2, 0.012), glass, 0, h / 2);
      add(new THREE.BoxGeometry(pw, FRAME, 0.05), metal, 0, FRAME / 2);
      add(new THREE.BoxGeometry(pw, FRAME * 2.5, 0.05), metal, 0, FRAME * 1.25 + 0.0); // kick plate
      add(new THREE.BoxGeometry(pw, FRAME, 0.05), metal, 0, h - FRAME / 2);
      add(new THREE.BoxGeometry(FRAME, h, 0.05), metal, -pw / 2 + FRAME / 2, h / 2);
      add(new THREE.BoxGeometry(FRAME, h, 0.05), metal, pw / 2 - FRAME / 2, h / 2);
      scene.add(g);
      return g;
    };
    // Fixed panels on the outer track, sliders just inside them.
    const x0 = x - w / 2;
    for (const px of [x0 + pw / 2, x0 + w - pw / 2]) {
      const g = panel();
      g.position.set(px, y, z + 0.035);
      collision.addBox(px - pw / 2, y, z, px + pw / 2, y + h, z + 0.07).wall = true;
    }
    this.left = panel();
    this.right = panel();
    // Motor housing across the top, and a track along the floor.
    const housing = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.18, 0.34), metal);
    housing.position.set(x, y + h + 0.09, z);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(w, 0.012, 0.16), metal);
    sill.position.set(x, y + 0.006, z);
    scene.add(housing, sill);
    // Shut, the sliders block the middle.
    this.collider = collision.addBox(x - pw, y, z - 0.07, x + pw, y + h, z + 0.07);
    this.collider.wall = true;
    this.openCollider = collision.addBox(0, 0, 0, 0, 0, 0);
    this.openCollider.enabled = false;
    this.y = y;
    this.sync();
  }

  get isOpen() {
    return this.open > 0.5;
  }

  reset() {
    this.open = this.target = 0;
    this.holdFor = 0;
    this.sync();
  }

  // (Doors that people shove open; this one opens itself.)
  openFrom() {}

  setOpen() {
    this.open = this.target = 1;
    this.holdFor = HOLD_OPEN;
    this.sync();
  }

  // Is someone (at pos) close enough, on either side, to set it off?
  near(pos) {
    return Math.abs(pos.y - this.y) < 1.2 && Math.abs(pos.x - this.x) < this.w / 2 + 0.6 && Math.abs(pos.z - this.z) < SENSE_DEPTH;
  }

  update(dt, player) {
    const someone = !this.locked && ((player && this.near(player.pos)) || this.senses().some((p) => this.near(p.pos)));
    if (someone) this.holdFor = HOLD_OPEN;
    else this.holdFor = Math.max(0, this.holdFor - dt);
    const want = this.holdFor > 0 ? 1 : 0;
    if (want !== this.target) {
      this.target = want;
      sfx.autoDoor({ x: this.x, y: this.y + 1.5, z: this.z }, want === 1);
    }
    const speed = this.target ? OPEN_SPEED : CLOSE_SPEED;
    this.open += Math.sign(this.target - this.open) * Math.min(Math.abs(this.target - this.open), speed * dt);
    this.sync();
  }

  sync() {
    // Eased, so they start and stop gently; they end tucked behind the fixed panels.
    const e = this.open * this.open * (3 - 2 * this.open);
    const travel = this.pw * 0.95;
    this.left.position.set(this.x - this.pw / 2 - e * travel, this.y, this.z - 0.035);
    this.right.position.set(this.x + this.pw / 2 + e * travel, this.y, this.z - 0.035);
    this.collider.enabled = this.open < 0.85;
  }
}
