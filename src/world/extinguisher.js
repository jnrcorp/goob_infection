import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toTexture } from '../render/textures.js';
import { placer } from './furniture.js';

const NC = { collide: false };
const ROT = { n: 0, e: 1, s: 2, w: 3 }; // quarter turns (see placer)
const RADIUS = 0.09;
const AXIS_Z = 0.125; // the cylinder's center, out from the wall

// A wall-mounted fire extinguisher: a red cylinder strapped to a bracket, with
// a squeeze handle, a pressure gauge and a hose ending in a black horn, and a
// pictogram sign above. (x, y, z) is on the wall's surface, at the bottom of
// the cylinder; facing is the way it points into the room, as for sign().
export function fireExtinguisher(b, scene, x, y, z, facing) {
  const p = placer(b, x, z, ROT[facing], y);

  // Bracket: a plate on the wall and two straps around the cylinder.
  p(-0.045, 0.04, 0, 0.045, 0.46, 0.04, 'metal', NC);
  for (const h of [0.1, 0.33]) p.shape(new THREE.CylinderGeometry(RADIUS + 0.003, RADIUS + 0.003, 0.022, 28, 1, true), 0, h, AXIS_Z, 'steel');

  // Cylinder: rounded at the bottom, domed up to the neck.
  const profile = [[0, 0], [0.07, 0], [0.084, 0.008], [RADIUS, 0.025], [RADIUS, 0.39], [0.086, 0.415], [0.074, 0.437], [0.055, 0.453], [0.03, 0.462], [0, 0.462]];
  p.shape(new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), 28), 0, 0, AXIS_Z, 'red');

  // Valve: a steel collar and a black head.
  p.shape(new THREE.CylinderGeometry(0.026, 0.03, 0.035, 16), 0, 0.475, AXIS_Z, 'steel');
  p.round(-0.032, 0.49, AXIS_Z - 0.024, 0.032, 0.55, AXIS_Z + 0.024, 'rubber', 0.008, NC);

  // The carrying handle, and the lever above it that you squeeze.
  const lever = (length, tilt, ly, mat) => {
    const g = new THREE.BoxGeometry(length, 0.014, 0.03);
    g.translate(length / 2, 0, 0);
    g.rotateZ(tilt);
    p.shape(g, -0.02, ly, AXIS_Z, mat);
  };
  lever(0.16, -0.06, 0.54, 'steel');
  lever(0.17, 0.3, 0.556, 'rubber');

  // Safety pin: a yellow ring hanging in front of the head.
  p.shape(new THREE.TorusGeometry(0.017, 0.0035, 8, 20), 0.045, 0.52, AXIS_Z + 0.03, 'paintYellow');

  // Pressure gauge, facing the room, its needle in the green.
  const gauge = new THREE.CylinderGeometry(0.024, 0.024, 0.014, 20);
  gauge.rotateX(Math.PI / 2);
  p.shape(gauge, 0, 0.52, AXIS_Z + 0.03, 'steel');

  // Hose: out of the side of the head and down to the horn, clipped beside
  // the cylinder.
  const hose = new THREE.CatmullRomCurve3([
    [-0.025, 0.525, 0], [-0.075, 0.53, 0.005], [-0.125, 0.485, 0.012], [-0.137, 0.4, 0.015], [-0.128, 0.3, 0.015], [-0.125, 0.22, 0.015],
  ].map((v) => new THREE.Vector3(...v)));
  p.shape(new THREE.TubeGeometry(hose, 28, 0.012, 10), 0, 0, AXIS_Z, 'rubber');
  p.shape(new THREE.CylinderGeometry(0.015, 0.03, 0.15, 16), -0.125, 0.15, AXIS_Z + 0.015, 'rubber');
  p(-0.125, 0.24, AXIS_Z + 0.009, -0.08, 0.255, AXIS_Z + 0.021, 'steel', NC);

  // The sign's backing plate.
  p(-0.135, 0.66125, 0, 0.135, 0.99875, 0.01, 'metal', NC);

  // Printed parts: the gauge's dial, the label around the front of the
  // cylinder, and the sign on the wall, merged into one mesh.
  const arc = 2.2;
  const prints = mergeGeometries([
    fromAtlas(new THREE.CircleGeometry(0.02, 20), ATLAS.gauge).translate(0, 0.52, AXIS_Z + 0.038),
    fromAtlas(new THREE.CylinderGeometry(RADIUS + 0.002, RADIUS + 0.002, 0.17, 20, 1, true, -arc / 2, arc), ATLAS.label).translate(0, 0.215, AXIS_Z),
    fromAtlas(new THREE.PlaneGeometry(0.27, 0.3375), ATLAS.sign).translate(0, 0.83, 0.012),
  ]);
  const mesh = new THREE.Mesh(prints, printMaterial());
  mesh.position.set(x, y, z);
  mesh.rotation.y = ROT[facing] * Math.PI / 2;
  scene.add(mesh);
}

// Every extinguisher's printed parts share one canvas; where each is on it.
const ATLAS_W = 1024;
const ATLAS_H = 640;
const ATLAS = {
  sign: { x: 0, y: 0, w: 512, h: 640, draw: drawSign },
  label: { x: 512, y: 0, w: 512, h: 440, draw: drawLabel },
  gauge: { x: 512, y: 480, w: 128, h: 128, draw: drawGauge },
};

// Point a geometry's UVs at its part of the canvas.
function fromAtlas(geometry, { x, y, w, h }) {
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (x + uv.getX(i) * w) / ATLAS_W, 1 - (y + (1 - uv.getY(i)) * h) / ATLAS_H);
  }
  return geometry;
}

// The shared material: a bit dim (bright whites would bloom), glowing faintly
// so it can be read in dark rooms.
let shared = null;
function printMaterial() {
  if (shared) return shared;
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = ATLAS_H;
  const g = canvas.getContext('2d');
  for (const part of Object.values(ATLAS)) {
    g.save();
    g.translate(part.x, part.y);
    part.draw(g, part.w, part.h);
    g.restore();
  }
  const map = toTexture(canvas, 4);
  map.magFilter = THREE.LinearFilter;
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  shared = new THREE.MeshLambertMaterial({ map, color: 0xc4c4c4, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.08 });
  return shared;
}

function drawGauge(g) {
  g.fillStyle = '#f2f2ee';
  g.fillRect(0, 0, 128, 128);
  g.lineWidth = 20;
  // Red (empty), green (charged), red (overcharged), clockwise over the top.
  for (const [color, from, to] of [['#c02020', 0.85, 1.25], ['#2f9a3a', 1.25, 1.75], ['#c02020', 1.75, 2.15]]) {
    g.strokeStyle = color;
    g.beginPath();
    g.arc(64, 64, 42, from * Math.PI, to * Math.PI);
    g.stroke();
  }
  g.strokeStyle = '#161616';
  g.lineWidth = 7;
  g.beginPath();
  g.moveTo(64, 70);
  g.lineTo(70, 22);
  g.stroke();
}

function drawLabel(g, w, h) {
  g.fillStyle = '#f2f2ee';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#a81e1e';
  g.fillRect(0, 0, w, 120);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.font = 'bold 84px Arial, sans-serif';
  g.fillText('FIRE', w / 2, 64);
  g.fillStyle = '#101010';
  g.font = 'bold 58px Arial, sans-serif';
  g.fillText('EXTINGUISHER', w / 2, 162, w - 40);
  // Instructions, too small to read: three pictures with lines under them.
  for (let i = 0; i < 3; i++) {
    const x = 60 + i * 140;
    g.fillStyle = '#a81e1e';
    g.fillRect(x, 210, 112, 112);
    g.fillStyle = '#ffffff';
    g.font = 'bold 84px Arial, sans-serif';
    g.fillText(String(i + 1), x + 56, 270);
    g.fillStyle = '#555555';
    for (let k = 0; k < 3; k++) g.fillRect(x, 344 + k * 26, k === 2 ? 70 : 112, 10);
  }
}

// The standard sign: a white extinguisher and a flame on red.
function drawSign(g, w, h) {
  g.fillStyle = '#b01c1c';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = g.fillStyle = '#ffffff';
  g.lineWidth = 12;
  g.strokeRect(18, 18, w - 36, h - 36);

  // Extinguisher: body, neck, levers, hose and horn.
  g.beginPath();
  g.roundRect(150, 190, 130, 270, [50, 50, 14, 14]);
  g.fill();
  g.fillRect(198, 140, 34, 60);
  g.lineCap = g.lineJoin = 'round';
  g.lineWidth = 18;
  g.beginPath();
  g.moveTo(300, 80);
  g.lineTo(205, 122);
  g.lineTo(300, 142);
  g.stroke();
  g.lineWidth = 16;
  g.beginPath();
  g.moveTo(205, 140);
  g.bezierCurveTo(90, 120, 100, 230, 104, 330);
  g.stroke();
  g.beginPath();
  g.moveTo(94, 320);
  g.lineTo(114, 320);
  g.lineTo(130, 420);
  g.lineTo(78, 420);
  g.fill();

  // Flame.
  g.beginPath();
  g.moveTo(385, 215);
  g.bezierCurveTo(400, 290, 460, 320, 455, 390);
  g.bezierCurveTo(452, 440, 420, 460, 385, 460);
  g.bezierCurveTo(345, 460, 315, 435, 315, 390);
  g.bezierCurveTo(315, 350, 340, 335, 345, 295);
  g.bezierCurveTo(362, 310, 366, 325, 368, 340);
  g.bezierCurveTo(388, 305, 390, 260, 385, 215);
  g.fill();

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 60px Arial, sans-serif';
  g.fillText('FIRE', w / 2, 512);
  g.font = 'bold 48px Arial, sans-serif';
  g.fillText('EXTINGUISHER', w / 2, 572, w - 80);
}
