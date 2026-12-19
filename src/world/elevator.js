import * as THREE from 'three';
import { sfx } from '../core/sound.js';
import { toTexture } from '../render/textures.js';

const CAR_SPEED = 1.6;   // m/s
const DOOR_SPEED = 1.1;  // fraction per second
const HOLD_OPEN = 4;     // seconds before doors close on their own
const CAR_HEIGHT = 3;
const ARRIVE = 1e-3;     // (a floor this close counts as reached, not passed)
const DISPLAY_W = 0.56; // floor display over each landing's doors
const DISPLAY_H = 0.18;
// Floor buttons: dim until pressed, then lit amber until the car arrives.
const BUTTON_OFF = new THREE.Color(0.38, 0.38, 0.36);
const BUTTON_ON = new THREE.Color(1.7, 1.15, 0.45);
const LAMP_OFF = new THREE.Color(0.12, 0.1, 0.06);
const LAMP_ON = new THREE.Color(1.8, 1.3, 0.5);

// A floor button's face: its name, light on dark (tinted by the material).
function buttonLabel(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 80;
  canvas.height = 64;
  const g = canvas.getContext('2d');
  g.fillStyle = '#2a2a2a';
  g.fillRect(0, 0, 80, 64);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 4;
  g.strokeRect(5, 5, 70, 54);
  g.fillStyle = '#ffffff';
  g.font = `bold ${text.length > 3 ? 20 : 28}px "Courier New", monospace`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 40, 34, 70);
  const map = toTexture(canvas);
  map.magFilter = THREE.LinearFilter;
  return map;
}

// Elevator car that travels between floors, with sliding shaft doors and
// call buttons on each floor. Phases: closed → opening → open → closing → moving.
// Any number of floors can be pressed at once (`stops`): the car keeps
// going the way it's headed, stopping at each pressed floor it comes to,
// then turns round for the rest.
export class Elevator {
  constructor(ctx, def) {
    const { scene, collision, materials, interactions } = ctx;
    this.def = def;
    this.hud = ctx.hud;
    this.lockedMessage = null;
    this.floors = def.floors;
    this.current = def.startFloor;
    this.stops = new Set();
    this.dir = 0; // +1 up, -1 down, 0 idle
    this.carY = this.floors[this.current];
    this.phase = 'closed';
    this.timer = 0;
    this.open = this.floors.map(() => 0);
    // Who else rides along (people standing in the car): a list of things
    // with a `pos`. (The player and the bins ride on the car floor itself.)
    this.riders = () => [];
    // Someone holding the doors (Marcy, on Easy: see story/sidekick.js).
    this.holdOpen = () => false;

    const { x0, x1, z0, z1 } = def;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const w = x1 - x0;
    const d = z1 - z0;
    const steel = materials.get('steel');

    // Car
    this.car = new THREE.Group();
    scene.add(this.car);
    const add = (geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      this.car.add(m);
      return m;
    };
    add(new THREE.BoxGeometry(w, 0.15, d), materials.get('freezerFloor'), cx, -0.075, cz);
    add(new THREE.BoxGeometry(w, 0.1, d), steel, cx, CAR_HEIGHT - 0.05, cz);
    add(new THREE.BoxGeometry(1.2, 0.02, 0.5), materials.get('light'), cx, CAR_HEIGHT - 0.11, cz);
    add(new THREE.BoxGeometry(0.03, CAR_HEIGHT - 0.1, d), steel, x0 + 0.02, (CAR_HEIGHT - 0.1) / 2, cz);
    add(new THREE.BoxGeometry(0.03, CAR_HEIGHT - 0.1, d), steel, x1 - 0.02, (CAR_HEIGHT - 0.1) / 2, cz);
    add(new THREE.BoxGeometry(w, CAR_HEIGHT - 0.1, 0.03), steel, cx, (CAR_HEIGHT - 0.1) / 2, z1 - 0.02);
    add(new THREE.BoxGeometry(w - 0.2, 0.05, 0.05), materials.get('metal'), cx, 0.95, z1 - 0.08);
    // Control panel on the side wall: one button per floor, top floor highest.
    const n = this.floors.length;
    const spacing = 0.13;
    add(new THREE.BoxGeometry(0.03, spacing * n + 0.12, 0.25), materials.get('plastic'), x1 - 0.05, 1.2, z0 + 0.45);
    const name = (i) => def.floorNames?.[i] ?? `${i + 1}F`;
    // Each button shows its floor; only the one you've pressed (where the car
    // is headed) lights up (see updateButtons).
    this.buttonFaces = [];
    const plastic = materials.get('plastic');
    this.floors.forEach((_, i) => {
      const y = 1.2 + (i - (n - 1) / 2) * spacing;
      const face = new THREE.MeshBasicMaterial({ map: buttonLabel(name(i)), color: BUTTON_OFF.clone() });
      this.buttonFaces.push(face);
      // (Box faces: +x, -x, +y, -y, +z, -z. The label's on -x, facing into the car.)
      const button = add(new THREE.BoxGeometry(0.03, 0.08, 0.1), [plastic, face, plastic, plastic, plastic, plastic], x1 - 0.075, y, z0 + 0.45);
      interactions.add({
        mesh: button,
        label: () => {
          if (this.jammed) return 'Out of service';
          if (this.phase === 'moving') return 'Elevator moving…';
          return i === this.current ? `${name(i)} (you're here)` : `Go to ${name(i)}`;
        },
        use: () => this.request(i),
      });
    });

    this.floorCollider = collision.addBox(x0, 0, z0, x1, 0, z1);
    this.ceilingCollider = collision.addBox(x0, 0, z0, x1, 0, z1);
    this.syncCar();

    // Shaft doors and call buttons on each floor
    const hw = def.doorW / 2;
    const z = def.doorZ;
    this.doors = this.floors.map((fy, i) => {
      const left = new THREE.Mesh(new THREE.BoxGeometry(hw, 2.2, 0.05), steel);
      const right = new THREE.Mesh(new THREE.BoxGeometry(hw, 2.2, 0.05), steel);
      left.position.set(def.doorAt - hw / 2, fy + 1.1, z);
      right.position.set(def.doorAt + hw / 2, fy + 1.1, z);
      scene.add(left, right);
      const collider = collision.addBox(def.doorAt - hw, fy, z - 0.1, def.doorAt + hw, fy + 2.2, z + 0.1);

      const bx = def.doorAt + hw + 0.35;
      const button = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 0.04), materials.get('plastic'));
      button.position.set(bx, fy + 1.2, z - 0.12);
      // Lit only while the car's on its way here (see updateButtons).
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.02), new THREE.MeshBasicMaterial({ color: LAMP_OFF.clone() }));
      this.lamps = this.lamps ?? [];
      this.lamps.push(lamp.material);
      lamp.position.set(bx, fy + 1.2, z - 0.145);
      scene.add(button, lamp);
      interactions.add({
        mesh: [button, lamp],
        label: () => (this.locked ? 'Keypad' : this.jammed ? 'Elevator: out of service' : 'Call elevator'),
        use: () => this.request(i),
      });

      // Threshold plate filling the doorway (the wall's thickness) between
      // the landing floor and the car, so you can't see down the shaft.
      // A hair above the floor so it doesn't flicker against it.
      const sill = new THREE.Mesh(new THREE.BoxGeometry(def.doorW + 0.1, 0.2, z0 - (z - 0.12)), materials.get('metal'));
      sill.position.set(def.doorAt, fy - 0.096, (z - 0.12 + z0) / 2);
      scene.add(sill);
      collision.addBox(def.doorAt - hw - 0.05, fy - 0.2, z - 0.12, def.doorAt + hw + 0.05, fy + 0.004, z0);

      // Floor display above the doors (every landing shows the same thing).
      const display = new THREE.Mesh(new THREE.PlaneGeometry(DISPLAY_W, DISPLAY_H), this.displayMaterial);
      display.position.set(def.doorAt, fy + 2.31, z - 0.13);
      display.rotation.y = Math.PI; // face the hallway (-z)
      scene.add(display);

      return { left, right, collider, fy };
    });

    // Inside the car: a front wall with a doorway lined up with the landing
    // doors, car doors that slide with them, and a floor display above.
    const fz = z0 + 0.03;
    const wallH = CAR_HEIGHT - 0.1;
    const leftW = def.doorAt - hw - x0;
    const rightW = x1 - (def.doorAt + hw);
    add(new THREE.BoxGeometry(leftW, wallH, 0.03), steel, x0 + leftW / 2, wallH / 2, fz);
    add(new THREE.BoxGeometry(rightW, wallH, 0.03), steel, x1 - rightW / 2, wallH / 2, fz);
    add(new THREE.BoxGeometry(def.doorW, wallH - 2.2, 0.03), steel, def.doorAt, 2.2 + (wallH - 2.2) / 2, fz);
    this.carDoors = {
      left: add(new THREE.BoxGeometry(hw, 2.2, 0.04), steel, def.doorAt - hw / 2, 1.1, z0 + 0.07),
      right: add(new THREE.BoxGeometry(hw, 2.2, 0.04), steel, def.doorAt + hw / 2, 1.1, z0 + 0.07),
    };
    // Closed car doors block the doorway while the car is between floors.
    this.carDoorCollider = collision.addBox(def.doorAt - hw, 0, z0 + 0.03, def.doorAt + hw, 2.2, z0 + 0.11);
    this.carDoorCollider.wall = true;
    const inside = add(new THREE.PlaneGeometry(DISPLAY_W, DISPLAY_H), this.displayMaterial, def.doorAt, 2.45, fz + 0.02);
    inside.rotation.y = 0; // faces into the car (+z)

    this.syncCar();
    this.syncDoors();
    this.updateDisplay();
  }

  // One canvas shared by every landing's display: which floor the car is at
  // (or passing), with an arrow while it's moving.
  get displayMaterial() {
    if (this.display) return this.display.material;
    const canvas = document.createElement('canvas');
    canvas.width = 192;
    canvas.height = 62;
    const map = toTexture(canvas);
    map.magFilter = THREE.LinearFilter;
    map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    const material = new THREE.MeshBasicMaterial({ map, color: new THREE.Color(1.6, 1.6, 1.6) });
    this.display = { canvas, map, material, text: null };
    return material;
  }

  updateDisplay() {
    const name = (i) => this.def.floorNames?.[i] ?? `${i + 1}F`;
    // The floor the car is nearest, so it counts past floors on the way.
    let near = 0;
    this.floors.forEach((fy, i) => { if (Math.abs(fy - this.carY) < Math.abs(this.floors[near] - this.carY)) near = i; });
    let arrow = '';
    if (this.phase === 'moving') arrow = this.floors[this.target] > this.carY ? '▲' : '▼';
    const text = this.jammed ? 'OUT' : `${arrow} ${name(near)}`.trim();
    const d = this.display;
    if (d.text === text) return;
    d.text = text;
    const g = d.canvas.getContext('2d');
    const { width: w, height: h } = d.canvas;
    g.fillStyle = '#1a1a1a';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#050505';
    g.fillRect(4, 4, w - 8, h - 8);
    g.fillStyle = this.jammed ? '#ff4030' : '#ffb030';
    g.font = `bold ${Math.round(h * 0.62)}px "Courier New", monospace`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 2);
    d.map.needsUpdate = true;
  }

  reset() {
    this.current = this.target = this.def.startFloor;
    this.carY = this.floors[this.current];
    this.phase = 'closed';
    this.open.fill(0);
    this.syncCar();
    this.syncDoors();
  }

  // Breaks down: returns to the ground floor (y 0) and stays there with its
  // doors jammed open. Buttons stop working.
  jam() {
    const ground = Math.max(0, this.floors.indexOf(0));
    this.current = this.target = ground;
    this.carY = this.floors[ground];
    this.phase = 'jammed';
    this.open.fill(0);
    this.open[ground] = 0.8;
    this.syncCar();
    this.syncDoors();
  }

  // Working again (after the cleanup): stays where it is with its doors shut.
  repair() {
    if (!this.jammed) return;
    this.phase = 'closed';
    this.target = this.current;
    this.open.fill(0);
    this.syncDoors();
  }

  // The next floor the car will stop at (where it is, if nothing's pressed).
  // Only ever set to park the car (current = target = floor): that drops
  // every stop. (To send it somewhere, request().)
  get target() {
    return this.nextStop() ?? this.current;
  }

  set target(_floor) {
    this.stops = new Set();
    this.dir = 0;
  }

  // The nearest pressed floor ahead in the direction it's going, or failing
  // that the nearest one the other way.
  nextStop() {
    if (!this.stops.size) return null;
    const ahead = (dir) => {
      let best = null;
      for (const i of this.stops) {
        const d = (this.floors[i] - this.carY) * dir;
        if (d > -ARRIVE && (best === null || d < (this.floors[best] - this.carY) * dir)) best = i;
      }
      return best;
    };
    if (this.dir) return ahead(this.dir) ?? ahead(-this.dir);
    let best = null;
    for (const i of this.stops) if (best === null || Math.abs(this.floors[i] - this.carY) < Math.abs(this.floors[best] - this.carY)) best = i;
    return best;
  }

  get jammed() {
    return this.phase === 'jammed';
  }

  // Center of the car floor, for putting goob in it.
  get carFloorPoint() {
    return { x: (this.def.x0 + this.def.x1) / 2, y: this.carY, z: (this.def.z0 + this.def.z1) / 2 };
  }

  // When set (a message), the elevator won't go anywhere and says why
  // (the hidden one to B3, until you know the code).
  get locked() {
    return !!this.lockedMessage;
  }

  request(floor) {
    if (this.locked && !this.tryUnlock?.()) {
      this.hud?.toast(this.lockedMessage, 3);
      return;
    }
    // A floor that needs a key (chapter 2's roof): { index: message }.
    if (this.floorLocks?.[floor]) {
      this.hud?.toast(this.floorLocks[floor], 3);
      return;
    }
    if (this.jammed) return;
    if (floor === this.current && this.phase !== 'moving') {
      if (this.phase === 'closed' || this.phase === 'closing') this.phase = 'opening';
      else if (this.phase === 'open') this.timer = HOLD_OPEN;
      return;
    }
    // (Pressed while moving: it stops there on the way if it hasn't gone
    // past yet; otherwise on the way back.)
    this.stops.add(floor);
    if (this.phase === 'closed' || this.phase === 'opening' || this.phase === 'open') this.phase = 'closing';
  }

  playerInDoorway(player) {
    const { doorAt, doorW, doorZ } = this.def;
    const fy = this.floors[this.current];
    return Math.abs(player.pos.y - fy) < 1
      && Math.abs(player.pos.z - doorZ) < 0.45
      && Math.abs(player.pos.x - doorAt) < doorW / 2 + 0.3;
  }

  update(dt, player) {
    const i = this.current;
    switch (this.phase) {
      case 'opening':
        this.open[i] = Math.min(1, this.open[i] + dt * DOOR_SPEED);
        if (this.open[i] === 1) {
          this.phase = 'open';
          this.timer = HOLD_OPEN;
        }
        break;
      case 'open':
        this.timer -= dt;
        if (this.timer <= 0 && !this.playerInDoorway(player) && !this.holdOpen(this)) this.phase = 'closing';
        break;
      case 'closing':
        if (this.playerInDoorway(player) || this.holdOpen(this)) {
          this.phase = 'opening';
          break;
        }
        this.open[i] = Math.max(0, this.open[i] - dt * DOOR_SPEED);
        if (this.open[i] === 0) {
          this.stops.delete(i);
          const next = this.nextStop();
          if (next === null) {
            this.phase = 'closed';
            this.dir = 0;
          } else {
            this.phase = 'moving';
            this.dir = Math.sign(this.floors[next] - this.carY);
          }
        }
        break;
      case 'moving': {
        const from = this.carY;
        const next = this.nextStop();
        if (next === null) {
          // (Every stop dropped mid-ride: carry on to the nearest floor.)
          let near = 0;
          this.floors.forEach((fy, n) => { if (Math.abs(fy - this.carY) < Math.abs(this.floors[near] - this.carY)) near = n; });
          if (this.floors[near] === this.carY) {
            this.current = near;
            this.phase = 'opening';
            this.dir = 0;
            break;
          }
          this.stops.add(near);
          break;
        }
        this.dir = Math.sign(this.floors[next] - this.carY);
        const dy = this.floors[next] - this.carY;
        const step = CAR_SPEED * dt;
        if (Math.abs(dy) <= step + ARRIVE) {
          this.carY = this.floors[next];
          this.current = next;
          this.stops.delete(next);
          this.phase = 'opening';
          sfx.elevator({ x: this.def.doorAt, y: this.carY + 1.5, z: this.def.doorZ });
        } else {
          this.carY += Math.sign(dy) * step;
        }
        this.carry(from, this.carY - from);
        break;
      }
    }
    this.syncCar();
    this.syncDoors();
    this.updateDisplay();
    this.updateButtons();
  }

  // Everyone standing in the car (on its floor, at height `from`) moves up
  // or down with it.
  carry(from, dy) {
    if (!dy) return;
    const { x0, x1, z0, z1 } = this.def;
    for (const r of this.riders()) {
      const p = r.pos;
      if (p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1 && Math.abs(p.y - from) < 0.6) p.y += dy;
    }
  }

  // Each pressed floor's button (in the car) and call lamp (on that landing)
  // stay lit until the car gets there; every other button is dark.
  updateButtons() {
    const lit = (i) => !this.jammed && this.stops.has(i);
    this.buttonFaces.forEach((m, i) => m.color.copy(lit(i) ? BUTTON_ON : BUTTON_OFF));
    this.lamps.forEach((m, i) => m.color.copy(lit(i) ? LAMP_ON : LAMP_OFF));
  }

  syncCar() {
    this.car.position.y = this.carY;
    this.floorCollider.minY = this.carY - 0.15;
    this.floorCollider.maxY = this.carY;
    this.ceilingCollider.minY = this.carY + CAR_HEIGHT - 0.1;
    this.ceilingCollider.maxY = this.carY + CAR_HEIGHT;
    if (this.carDoorCollider) {
      this.carDoorCollider.minY = this.carY;
      this.carDoorCollider.maxY = this.carY + 2.2;
    }
  }

  syncDoors() {
    const hw = this.def.doorW / 2;
    const travel = hw - 0.1;
    this.doors.forEach((d, i) => {
      const f = this.open[i];
      d.left.position.x = this.def.doorAt - hw / 2 - f * travel;
      d.right.position.x = this.def.doorAt + hw / 2 + f * travel;
      // Half-open jammed doors still leave a gap wide enough to squeeze through.
      d.collider.enabled = f < (this.jammed ? 0.5 : 0.85);
    });
    // The car doors open and close with the landing doors of the floor the
    // car is at (they're shut while it moves).
    const f = this.phase === 'moving' ? 0 : this.open[this.current];
    this.carDoors.left.position.x = this.def.doorAt - hw / 2 - f * travel;
    this.carDoors.right.position.x = this.def.doorAt + hw / 2 + f * travel;
    this.carDoorCollider.enabled = f < (this.jammed ? 0.5 : 0.85);
  }
}
