import * as THREE from 'three';

// Rolls of duct tape. { enabled(tape), onTake(tape) } decide when they can be
// picked up and what happens; a taken roll hides until restored.
export function createDuctTape(ctx, spots, { enabled, onTake }) {
  const { scene, materials, interactions } = ctx;
  const tapeGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.07, 12);
  const coreGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.074, 10);

  return spots.map((spot, index) => {
    const group = new THREE.Group();
    group.position.set(spot.x, spot.y + 0.035, spot.z);
    group.rotation.y = index * 1.3;
    const roll = new THREE.Mesh(tapeGeo, materials.get('steel'));
    const core = new THREE.Mesh(coreGeo, materials.get('cardboard'));
    group.add(roll, core);
    scene.add(group);
    const tape = {
      index,
      group,
      get taken() { return !group.visible; },
      set taken(v) { group.visible = !v; },
    };
    interactions.add({
      mesh: [roll, core],
      label: 'Take duct tape (patches your suit)',
      enabled: () => !tape.taken && enabled(tape),
      use: () => onTake(tape),
    });
    return tape;
  });
}

// Hidden extras, lying about where you'd only find them by looking: chapter
// 1's vacuum upgrades (an XL tank, a turbo nozzle) and chapter 2's (quiet
// boots, antidote concentrate, the missing employees' badges). spots: [{ kind: 'tank' |
// 'nozzle' | 'boots' | 'concentrate' | 'badge', x, y, z, label }].
// { enabled(item), onTake(item) } as for tape.
// item.taken hides it; item.shown(on) hides it too, without taking it
// (chapter 2 has none of this).
export function createUpgrades(ctx, spots, { enabled, onTake }) {
  const { scene, materials, interactions } = ctx;
  const m = (name) => materials.get(name);
  return spots.map((spot) => {
    const group = new THREE.Group();
    group.position.set(spot.x, spot.y, spot.z);
    const parts = [];
    const add = (geo, mat, x, y, z, rx = 0, rz = 0) => {
      const mesh = new THREE.Mesh(geo, m(mat));
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, 0, rz);
      mesh.castShadow = true;
      group.add(mesh);
      parts.push(mesh);
    };
    if (spot.kind === 'tank') {
      // A fat yellow canister with steel end caps and a band.
      add(new THREE.CylinderGeometry(0.2, 0.2, 0.5, 18), 'suit', 0, 0.3, 0);
      add(new THREE.CylinderGeometry(0.205, 0.205, 0.05, 18), 'steel', 0, 0.05, 0);
      add(new THREE.CylinderGeometry(0.205, 0.205, 0.05, 18), 'steel', 0, 0.55, 0);
      add(new THREE.CylinderGeometry(0.21, 0.21, 0.06, 18), 'red', 0, 0.3, 0);
      add(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 10), 'steel', 0, 0.62, 0);
    } else if (spot.kind === 'boots') {
      // A pair of soft grey boots with thick rubber soles.
      for (const sx of [-0.1, 0.1]) {
        add(new THREE.BoxGeometry(0.11, 0.05, 0.28), 'rubber', sx, 0.025, 0);
        add(new THREE.BoxGeometry(0.1, 0.16, 0.12), 'metal', sx, 0.13, -0.07);
        add(new THREE.BoxGeometry(0.1, 0.07, 0.16), 'metal', sx, 0.085, 0.06);
      }
    } else if (spot.kind === 'concentrate') {
      // A small bottle of antidote concentrate, glowing blue.
      add(new THREE.CylinderGeometry(0.06, 0.06, 0.2, 14), 'lightBlue', 0, 0.1, 0);
      add(new THREE.CylinderGeometry(0.025, 0.03, 0.06, 10), 'steel', 0, 0.23, 0);
      add(new THREE.CylinderGeometry(0.062, 0.062, 0.05, 14), 'fridge', 0, 0.1, 0);
      // (A bigger invisible box to aim at: it's small.)
      const pick = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.32, 0.3), new THREE.MeshBasicMaterial({ visible: false }));
      pick.position.set(0, 0.15, 0);
      group.add(pick);
      parts.push(pick);
    } else if (spot.kind === 'badge') {
      // An employee badge on its lanyard, dropped on the floor.
      add(new THREE.BoxGeometry(0.07, 0.006, 0.1), 'fridge', 0, 0.004, 0);
      add(new THREE.BoxGeometry(0.05, 0.007, 0.03), 'lightBlue', 0, 0.005, -0.02);
      add(new THREE.BoxGeometry(0.02, 0.004, 0.3), 'red', 0.03, 0.002, 0.18, 0, 0);
      // (A bigger invisible box to aim at: it's tiny.)
      const pick = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.1, 0.45), new THREE.MeshBasicMaterial({ visible: false }));
      pick.position.set(0, 0.05, 0.08);
      group.add(pick);
      parts.push(pick);
    } else {
      // A long steel nozzle lying on the floor, flared at the end, red grip.
      add(new THREE.CylinderGeometry(0.045, 0.045, 0.55, 12), 'steel', 0, 0.05, 0, 0, Math.PI / 2);
      add(new THREE.CylinderGeometry(0.11, 0.045, 0.16, 14), 'steel', 0.35, 0.08, 0, 0, Math.PI / 2);
      add(new THREE.CylinderGeometry(0.055, 0.055, 0.14, 12), 'red', -0.2, 0.055, 0, 0, Math.PI / 2);
    }
    group.rotation.y = spot.yaw ?? 0;
    scene.add(group);
    const item = {
      ...spot,
      group,
      taken: false,
      shownNow: true,
      sync() { group.visible = item.shownNow && !item.taken; },
      shown(on) { item.shownNow = on; item.sync(); },
    };
    interactions.add({
      mesh: parts,
      label: spot.label,
      enabled: () => group.visible && enabled(item),
      use: () => onTake(item),
    });
    return item;
  });
}
