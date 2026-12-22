// node trailer/film.mjs [names...]: films the trailers' gameplay clips into
// trailer/clips/<name>/ (all of them, or the ones named). It drives headless
// Chrome over the DevTools protocol: opens the game with ?film (no game loop;
// see main.js), plays each shot's script one frame at a time and saves every
// frame as a JPEG, a steady 30 fps however slowly the frames are drawn.
// Needs the dev server running (npm run dev). Environment: GOOB_URL (the
// game, default http://localhost:8000/), CHROME (the browser), QUALITY
// (graphics preset, default medium).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), 'clips');
const GAME = process.env.GOOB_URL ?? 'http://localhost:8000/';
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = Number(process.env.PORT ?? 9351);

// Each clip: the game's URL options, how many frames, an optional setup run
// once things have settled (a JS expression; what it returns is logged), and
// act(i): JS run before frame i. In the page, F (below) has helpers.
const CLIPS = {
  // ----- Chapter 1 -----
  morning: { q: 'at=4,4,20,-130,-4', n: 120, act: (i) => `F.turn(2.2);F.hold('KeyW',${i > 20});` },
  dock: { q: 'stage=TO_FREEZER&at=26,0,3,-150,-4', n: 120, act: (i) => `F.hold('KeyW');F.turn(${i < 60 ? -1.2 : 1.2});` },
  // 1.9 m in front of the biggest blob of goob near the start (in the same
  // room), sucking it up.
  vacuum: {
    q: 'stage=CLEANUP', n: 120,
    setup: `(()=>{const W=F.P.world;const pick=[...F.P.goob.blobs.values()].filter(b=>b.volume>1.2).map(b=>{const n=b.node;const h=Math.hypot(n.normal.x,n.normal.z);const dx=h>0.5?n.normal.x/h:1,dz=h>0.5?n.normal.z/h:0;const fy=Math.round((n.pos.y-0.4)/4)*4;const s={x:n.pos.x+dx*1.9,y:fy,z:n.pos.z+dz*1.9};const r1=W.roomAt({x:n.pos.x,y:fy,z:n.pos.z}),r2=W.roomAt(s);return {b,s,ok:r1&&r2&&r1===r2&&!r1.outdoor};}).filter(c=>c.ok).sort((a,b)=>b.b.volume-a.b.volume)[0];if(!pick)return 'none';F.place(pick.s.x,pick.s.y,pick.s.z);const n=pick.b.node;F.P.player.lookTarget={x:n.pos.x,y:n.pos.y+0.1,z:n.pos.z};return W.roomAt(pick.s).name;})()`,
    act: (i) => `F.hold('Mouse0',${i > 12});`,
  },
  blast: { q: 'stage=CLEANUP', n: 105, act: (i) => `F.look('Stan');${i === 30 || i === 80 ? "F.tap('Mouse2');" : ''}` },
  cure: { q: 'stage=CURE', n: 135, act: (i) => `F.look('Walt');${i === 15 ? "F.tap('Mouse2');" : ''}F.hold('KeyF',${i > 30 && i < 120});` },
  escape: { q: 'stage=ESCAPE', n: 120, act: () => `F.hold('KeyW');F.hold('ShiftLeft');F.turn(0.6);` },

  // ----- Chapter 2 -----
  // Crouched behind a vat in the processing hall as Guard Blake's flashlight
  // goes by.
  sneak: {
    q: 'chapter=2&stage=C2_KEYCARD', n: 135,
    setup: `(()=>{const b=F.g('Guard Blake');F.run(20);for(let i=0;i<900&&!(b.pos.x>27.6&&b.pos.z>20.3);i++)F.run(1);F.place(25.4,b.pos.y,25.6);F.hold('KeyC');F.look(b,1.2);F.run(50);return 'Blake at '+F.at(b);})()`,
    act: (i) => `F.hold('KeyC');F.look('Guard Blake',1.2);F.hold('KeyS',${i > 50 && i < 95});`,
  },
  // Up behind Guard Reyes in the corridor, and a blast.
  knockout: {
    q: 'chapter=2&stage=C2_KEYCARD', n: 105,
    setup: `(()=>{const g=F.g('Guard Reyes');for(let i=0;i<900&&!(g.pos.x>8.5&&g.pos.z<16.1);i++)F.run(1);F.place(g.pos.x-3.6,g.pos.y,16.4);F.look(g,1.2);F.run(4);return 'Reyes at '+F.at(g);})()`,
    act: (i) => `F.look('Guard Reyes',1.1);if(!F.s.hit){F.hold('KeyW');if(F.d('Guard Reyes')<2.6&&${i}>12){F.tap('Mouse2');F.s.hit=1;}}else F.hold('KeyW',false);`,
  },
  // Dale, green, coming into the lobby: blast, then spray.
  defend: {
    q: 'chapter=2&stage=C2_DEFEND', n: 105,
    setup: `(()=>{const g=F.g('Dale');F.look(g);for(let i=0;i<900&&F.d('Dale')>6;i++){F.look(g);F.run(1);}return 'Dale at '+F.at(g);})()`,
    act: (i) => `F.look('Dale');if(!F.s.hit&&F.d('Dale')<3.2){F.tap('Mouse2');F.s.hit=${i};}F.hold('KeyF',!!F.s.hit&&${i}>F.s.hit+6);`,
  },
  // In the car and away east across the lot (short of x 56, where you arrive).
  drive: {
    q: 'chapter=2&stage=C2_DRIVE', n: 160,
    setup: `(()=>{const L=F.P.chapter.ch2.part2.launch;L.car.place(22,-7.5,-Math.PI/2);L.useCar();F.run(10);return 'car at '+F.at(L.car);})()`,
    act: (i) => `F.hold('KeyW',${i > 4});`,
  },
  // A slow pan across the sealed pods in the hangar.
  cargo: {
    q: 'chapter=2&stage=C2_CARGO', n: 105,
    act: (i) => `F.P.player.lookTarget={x:${(86 + (i / 104) * 16).toFixed(2)},y:1.4,z:31.8};`,
  },
  // Victoria on the roof, 6 m away: blast, spray, blast.
  boss: {
    q: 'chapter=2&stage=C2_BOSS&aimboss', n: 135,
    setup: `(()=>{const v=F.P.chapter.ch2.part2.boss,p=F.P.player.pos;const dx=p.x-v.pos.x,dz=p.z-v.pos.z,l=Math.hypot(dx,dz);F.place(v.pos.x+dx/l*6,p.y,v.pos.z+dz/l*6);F.run(6);return 'Victoria at '+F.at(v);})()`,
    act: (i) => `${i === 20 || i === 105 ? "F.tap('Mouse2');" : ''}F.hold('KeyF',${i > 30 && i < 95});`,
  },
  final: { q: 'chapter=2&stage=C2_FINAL&aimboss', n: 120, act: (i) => (i === 35 || i === 90 ? `F.tap('Mouse2');` : '') },
};

// In-page helpers. F.g(name): a guard, Victoria or anyone in the cast; F.hold
// and F.tap press keys (taps let go the next frame); F.look aims the camera;
// F.turn moves the mouse; F.place moves you; F.d: flat distance to someone;
// F.run(k): k frames without keeping them; F.s: scratch state for a shot.
const HELPERS = `window.F={P:goobProbe,taps:[],s:{},
 g(n){return this.P.chapter.ch2.targets.find(t=>t.name===n)||this.P.cast.all.find(c=>c.name===n);},
 hold(c,on=true){on?this.P.input.keys.add(c):this.P.input.keys.delete(c);},
 tap(c){this.P.input.keys.add(c);this.P.input.pressed.add(c);this.taps.push(c);},
 release(){for(const c of this.taps)this.P.input.keys.delete(c);this.taps=[];},
 look(n,h=1.3){const g=typeof n==='string'?this.g(n):n;if(g)this.P.player.lookTarget={x:g.pos.x,y:g.pos.y+h,z:g.pos.z};},
 turn(dx,dy=0){this.P.input.mouseDX+=dx;this.P.input.mouseDY+=dy;},
 place(x,y,z){this.P.player.pos.set(x,y,z);},
 d(n){const g=this.g(n),p=this.P.player.pos;return Math.hypot(g.pos.x-p.x,g.pos.z-p.z);},
 at(o){return [o.pos.x,o.pos.y,o.pos.z].map(v=>v.toFixed(1)).join(',');},
 run(k){for(let i=0;i<k;i++)goobFilm.frame(1/30,0.05);}};1`;

// ---------- Chrome ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, [
  '--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio',
  `--user-data-dir=${mkdtempSync(join(tmpdir(), 'goob-film-'))}`, `--remote-debugging-port=${PORT}`, '--window-size=1280,720', 'about:blank',
]);
let targets = [];
for (let i = 0; i < 40 && !targets.length; i++) {
  try { targets = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).filter((t) => t.type === 'page'); } catch {}
  if (!targets.length) await sleep(250);
}
if (!targets.length) throw new Error(`Chrome didn't start (${CHROME}); set CHROME`);
const ws = new WebSocket(targets[0].webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const waiting = new Map();
const send = (method, params = {}) => new Promise((res) => { const i = ++id; waiting.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) {
    if (m.error) console.log('DevTools error:', m.error.message);
    waiting.get(m.id)(m.result);
    waiting.delete(m.id);
  }
  if (m.method === 'Runtime.exceptionThrown') console.log('page error:', m.params.exceptionDetails.exception?.description);
});
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
  if (r?.exceptionDetails) console.log('error:', r.exceptionDetails.exception?.description);
  return r?.result?.value;
};
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

// ---------- Filming ----------
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CLIPS);
for (const name of names) {
  const clip = CLIPS[name];
  if (!clip) { console.log(`no clip called ${name} (${Object.keys(CLIPS).join(', ')})`); continue; }
  const t0 = Date.now();
  await send('Page.navigate', { url: `${GAME}?shot&nolock&probe&film&god&nohud&quality=${process.env.QUALITY ?? 'medium'}&${clip.q}` });
  let ready = false;
  for (let i = 0; i < 240 && !ready; i++) {
    await sleep(500);
    ready = await ev('!!window.goobFilm && window.goobProbe?.state === "playing"');
  }
  if (!ready) { console.log(name, ': the game never started'); continue; }
  await ev(HELPERS);
  // Settle in (the fade-in, people starting to move).
  await ev('F.run(25)');
  if (clip.setup) console.log(name, 'setup:', await ev(clip.setup));
  rmSync(join(OUT, name), { recursive: true, force: true });
  mkdirSync(join(OUT, name), { recursive: true });
  for (let i = 0; i < clip.n; i++) {
    const url = await ev(`F.release();${clip.act(i)};goobFilm.frame(1/30, 0.88)`);
    if (!url) { console.log(name, 'frame', i, 'failed'); break; }
    writeFileSync(join(OUT, name, `f${String(i).padStart(4, '0')}.jpg`), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
  }
  console.log(name, clip.n, 'frames,', ((Date.now() - t0) / 1000).toFixed(0) + ' s');
}
ws.close();
chrome.kill();
process.exit(0);
