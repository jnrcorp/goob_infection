import * as THREE from 'three';
import { sfx } from '../core/sound.js';

const FLUSH_TIME = 4.5;   // seconds before it can flush again (the tank refilling)
const HANDLE_DOWN = 0.6;  // seconds the handle stays pressed down

// Flushable toilets: a chrome handle on each tank (the toilets themselves
// are static, from stallRow), and E to flush. specs: [{ x, y, z, yaw }] for
// each handle, where yaw turns it to face out of the stall.
export function createToilets({ scene, interactions, materials }, specs) {
  const toilets = specs.map((s) => {
    const pivot = new THREE.Group();
    pivot.position.set(s.x, s.y, s.z);
    pivot.rotation.y = s.yaw;
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.018, 0.025), materials.get('steel'));
    lever.position.x = 0.05; // (pivots at its inner end)
    const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.012, 12), materials.get('steel'));
    boss.rotation.x = Math.PI / 2;
    pivot.add(lever, boss);
    scene.add(pivot);
    // A bigger invisible box over the whole toilet (bowl and tank) to aim at.
    const pick = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.9, 0.72), new THREE.MeshBasicMaterial({ visible: false }));
    pick.position.set(s.bowl.x, s.y - 0.72 + 0.45, s.bowl.z);
    pick.rotation.y = s.yaw;
    scene.add(pick);
    const toilet = { ...s, pivot, refill: 0 };
    interactions.add({
      mesh: [lever, boss, pick],
      label: () => (toilet.refill > 0 ? 'Toilet (refilling…)' : 'Flush the toilet'),
      use: () => {
        if (toilet.refill > 0) return;
        toilet.refill = FLUSH_TIME;
        sfx.flush({ x: s.x, y: s.y, z: s.z });
      },
    });
    return toilet;
  });

  return {
    // The handle dips while it's pressed, then springs back.
    update(dt) {
      for (const t of toilets) {
        if (t.refill <= 0) continue;
        t.refill = Math.max(0, t.refill - dt);
        const pressed = FLUSH_TIME - t.refill < HANDLE_DOWN;
        t.pivot.rotation.z += ((pressed ? -0.6 : 0) - t.pivot.rotation.z) * Math.min(1, dt * 14);
      }
    },
  };
}
