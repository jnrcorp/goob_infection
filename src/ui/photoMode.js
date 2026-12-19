// Photo mode (O by default): the world freezes, the HUD and your hands
// disappear, and the camera flies free. WASD moves, the mouse looks,
// Space / Shift go up and down, Ctrl moves slowly. Left click (or Enter)
// saves a PNG; O again puts the camera back where it was.

import * as THREE from 'three';
import { withKeys } from '../core/bindings.js';
import { unlock } from '../core/achievements.js';
import { settings, lookScale } from '../core/settings.js';

const SPEED = 4;
const RANGE = 25; // how far the camera may wander from where you stood
const PAD = 0.2; // how close it may get to a wall
const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const tmpDir = new THREE.Vector3();

export class PhotoMode {
  constructor({ camera, viewmodel, hud, collision }) {
    this.collision = collision;
    this.camera = camera;
    this.viewmodel = viewmodel;
    this.hud = hud;
    this.active = false;
    this.wantShot = false;
    this.saved = null;
    this.origin = null;
    this.yaw = 0;
    this.pitch = 0;
    this.banner = document.getElementById('photo-banner');
  }

  enter() {
    const c = this.camera;
    this.saved = { pos: c.position.clone(), rot: c.rotation.clone(), vm: this.viewmodel.scene.visible };
    this.origin = c.position.clone();
    this.yaw = c.rotation.y;
    this.pitch = c.rotation.x;
    this.viewmodel.scene.visible = false;
    if (this.banner) this.banner.textContent = withKeys('PHOTO MODE · WASD fly · Space / Shift up and down · Ctrl slow · Click to save a picture · O to go back');
    document.body.classList.add('photo');
    this.active = true;
  }

  exit() {
    if (!this.active) return;
    const c = this.camera;
    c.position.copy(this.saved.pos);
    c.rotation.copy(this.saved.rot);
    c.updateMatrixWorld();
    this.viewmodel.scene.visible = this.saved.vm;
    document.body.classList.remove('photo');
    this.active = false;
    this.wantShot = false;
  }

  toggle() {
    if (this.active) this.exit();
    else this.enter();
  }

  update(dt, input, active) {
    if (!this.active || !active) return;
    this.yaw -= input.mouseDX * lookScale();
    this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - input.mouseDY * lookScale() * (settings.invertY ? -1 : 1)));
    const k = input.keys;
    const fwd = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    const side = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    const up = (k.has('Space') ? 1 : 0) - (k.has('ShiftLeft') || k.has('ShiftRight') ? 1 : 0);
    const speed = SPEED * (k.has('ControlLeft') || k.has('ControlRight') ? 0.25 : 1) * dt;
    const c = this.camera;
    // Forward follows the look direction (pitch included), like a drone.
    const cp = Math.cos(this.pitch);
    const move = [
      (-Math.sin(this.yaw) * cp * fwd + Math.cos(this.yaw) * side) * speed,
      (Math.sin(this.pitch) * fwd + up) * speed,
      (-Math.cos(this.yaw) * cp * fwd - Math.sin(this.yaw) * side) * speed,
    ];
    // One axis at a time, so it slides along walls instead of through them.
    // (Unless it's already stuck in something: then it may fly out.)
    const stuck = this.collision.pointInside(c.position);
    move.forEach((m, i) => {
      if (!m) return;
      tmpDir.copy(AXES[i]).multiplyScalar(Math.sign(m));
      const free = this.collision.raycast(c.position, tmpDir, Math.abs(m) + PAD);
      if (!stuck && free < Math.abs(m) + PAD) return;
      c.position.addScaledVector(AXES[i], m);
    });
    // (On a leash, so it can't wander off to the edge of the map.)
    const d = c.position.distanceTo(this.origin);
    if (d > RANGE) c.position.lerp(this.origin, 1 - RANGE / d);
    c.rotation.set(this.pitch, this.yaw, 0);
    c.updateMatrixWorld();
    if (input.wasPressed('Mouse0') || input.wasPressed('Enter')) this.wantShot = true;
  }

  // Called right after a frame is drawn, while the picture's still in the
  // canvas (the renderer doesn't keep its drawing buffer).
  capture(canvas) {
    if (!this.wantShot) return;
    this.wantShot = false;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    const t = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    a.download = `goob-${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}.png`;
    a.href = url;
    a.click();
    unlock('photo');
    if (this.banner) {
      this.banner.classList.remove('flash');
      void this.banner.offsetWidth;
      this.banner.classList.add('flash');
    }
  }
}
