import * as THREE from 'three';

// Little particle bursts in the world: a puff of antidote-blue sparkles
// when someone is cured. One shared set for the game: main.js gives it the
// scene (setBurstScene) and steps it every frame (updateBursts).

const COUNT = 46;
const LIFE = 1.1; // seconds
let scene = null;
const live = [];

export function setBurstScene(s) {
  scene = s;
}

// A burst around a person standing at pos (their feet).
export function cureBurst(pos, color = 0x9fe2ff) {
  if (!scene) return;
  const positions = new Float32Array(COUNT * 3);
  const velocities = new Float32Array(COUNT * 3);
  for (let i = 0; i < COUNT; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 0.15 + Math.random() * 0.25;
    positions[i * 3] = pos.x + Math.cos(a) * r;
    positions[i * 3 + 1] = pos.y + 0.3 + Math.random() * 1.4;
    positions[i * 3 + 2] = pos.z + Math.sin(a) * r;
    const out = 0.6 + Math.random() * 1.2;
    velocities[i * 3] = Math.cos(a) * out;
    velocities[i * 3 + 1] = 0.6 + Math.random() * 1.4;
    velocities[i * 3 + 2] = Math.sin(a) * out;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color, size: 0.09, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);
  live.push({ points, velocities, t: 0 });
}

export function updateBursts(dt) {
  for (let i = live.length - 1; i >= 0; i--) {
    const b = live[i];
    b.t += dt;
    const attr = b.points.geometry.attributes.position;
    const p = attr.array;
    const drag = Math.exp(-2.2 * dt);
    for (let k = 0; k < p.length; k += 3) {
      b.velocities[k] *= drag;
      b.velocities[k + 1] = b.velocities[k + 1] * drag + 0.4 * dt; // (drifting up)
      b.velocities[k + 2] *= drag;
      p[k] += b.velocities[k] * dt;
      p[k + 1] += b.velocities[k + 1] * dt;
      p[k + 2] += b.velocities[k + 2] * dt;
    }
    attr.needsUpdate = true;
    b.points.material.opacity = Math.max(0, 1 - b.t / LIFE);
    if (b.t >= LIFE) {
      scene.remove(b.points);
      b.points.geometry.dispose();
      b.points.material.dispose();
      live.splice(i, 1);
    }
  }
}
