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

// Hidden vacuum upgrades (chapter 1): an XL tank and a turbo nozzle, lying
// about where you'd only find them by looking. spots: [{ kind: 'tank' |
// 'nozzle', x, y, z, label }]. { enabled(item), onTake(item) } as for tape.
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
