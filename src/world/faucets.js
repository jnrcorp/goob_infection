import * as THREE from 'three';
import { sfx, startWater } from '../core/sound.js';

// Taps you can turn on and off (E): a stream of water from the spout down
// into the basin, a little splash where it lands, and the sound of it
// running until you turn it off. The faucets themselves are static scenery;
// specs say where each one is: { id, spout: {x,y,z} (where water comes out),
// basinY (where it lands), pick: {x,y,z} (where to aim) }.
// A faucet's `blocked()` can hand it over to something else for a while
// (the "brush your teeth" chore at home).
const STREAM = { top: 0.006, bottom: 0.009 };

export function createFaucets({ scene, interactions }, specs) {
  const waterMat = new THREE.MeshBasicMaterial({ color: 0xcfeaff, transparent: true, opacity: 0.55, depthWrite: false });
  const splashMat = new THREE.MeshBasicMaterial({ color: 0xe8f6ff, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
  const pickMat = new THREE.MeshBasicMaterial({ visible: false });
  let time = 0;

  const faucets = specs.map((s) => {
    const fall = s.spout.y - s.basinY;
    const stream = new THREE.Mesh(new THREE.CylinderGeometry(STREAM.top, STREAM.bottom, fall, 10, 1, true), waterMat);
    stream.position.set(s.spout.x, s.basinY + fall / 2, s.spout.z);
    const splash = new THREE.Mesh(new THREE.RingGeometry(0.012, 0.05, 20), splashMat);
    splash.rotation.x = -Math.PI / 2;
    splash.position.set(s.spout.x, s.basinY + 0.003, s.spout.z);
    stream.visible = splash.visible = false;
    scene.add(stream, splash);
    const pick = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.22), pickMat);
    pick.position.set(s.pick.x, s.pick.y, s.pick.z);
    scene.add(pick);
    const faucet = { ...s, stream, splash, on: false, sound: null, blocked: () => false };
    interactions.add({
      mesh: pick,
      label: () => (faucet.on ? 'Turn off the tap' : 'Turn on the tap'),
      enabled: () => !faucet.blocked(),
      use: () => set(faucet, !faucet.on),
    });
    return faucet;
  });

  function set(f, on) {
    if (f.on === on) return;
    f.on = on;
    f.stream.visible = f.splash.visible = on;
    sfx.ui();
    if (on) f.sound = startWater({ x: f.spout.x, y: f.basinY, z: f.spout.z });
    else {
      f.sound?.stop();
      f.sound = null;
    }
  }

  return {
    list: faucets,
    get(id) {
      return faucets.find((f) => f.id === id);
    },
    // Every tap off (a new game).
    reset() {
      for (const f of faucets) set(f, false);
    },
    // The water shimmers and the splash pulses; the sound follows you.
    update(dt) {
      time += dt;
      for (const f of faucets) {
        if (!f.on) continue;
        const k = 1 + Math.sin(time * 37 + f.spout.x * 5) * 0.12;
        f.stream.scale.set(k, 1, 2 - k);
        f.splash.scale.setScalar(1 + Math.sin(time * 23 + f.spout.z) * 0.18);
        f.sound?.update();
      }
      waterMat.opacity = 0.5 + Math.sin(time * 29) * 0.06;
    },
  };
}
