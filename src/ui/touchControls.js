// On-screen controls for phones and tablets. The left part of the screen is
// a thumbstick (it appears wherever your thumb lands); dragging anywhere else
// turns the view; the buttons on the right press the game's keys.
//
// Everything feeds the same Input the keyboard and mouse do: buttons add the
// default key codes ('KeyE', 'Mouse0'...), the stick sets input.stick (and
// W/A/S/D for the car), and drags add to the mouse movement.

const STICK_RADIUS = 56; // px the thumb can move from the stick's center
const DEAD = 0.12; // stick movement ignored near the center
const RUN_AT = 0.92; // pushed this far: run
const KEY_AT = 0.4; // pushed this far: W/A/S/D count as held (driving)
const LOOK_SPEED = 1.7; // a finger drag turns more than the same mouse move

// [label, code, kind]: 'hold' (held while touched), 'tap', 'toggle'.
const BUTTONS = [
  ['Vacuum', 'Mouse0', 'hold', 'big'],
  ['Blast', 'Mouse2', 'tap'],
  ['Use', 'KeyE', 'tap'],
  ['Jump', 'Space', 'tap'],
  ['Crouch', 'KeyC', 'toggle'],
  ['Spray', 'KeyF', 'hold'],
];
const SMALL = [
  ['Let go', 'KeyQ', 'tap'],
  ['Marcy', 'KeyX', 'tap'],
  ['Files', 'KeyJ', 'tap'],
];

export function touchScreen() {
  return matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
}

export class TouchControls {
  constructor(input, { onPause } = {}) {
    this.input = input;
    this.onPause = onPause;
    this.enabled = false;
    this.root = document.getElementById('touch');
    this.stickEl = document.createElement('div');
    this.stickEl.className = 'touch-stick';
    this.stickEl.hidden = true;
    this.knob = document.createElement('div');
    this.knob.className = 'touch-knob';
    this.stickEl.append(this.knob);
    this.root.append(this.stickEl);

    this.stick = null; // { id, x0, y0, x, y }
    this.look = null; // { id, x, y }
    this.held = new Map(); // pointer id -> code
    this.toggled = new Set();
    this.heldKeys = new Set(); // W/A/S/D/Shift the stick is holding

    const pad = document.createElement('div');
    pad.className = 'touch-buttons';
    const small = document.createElement('div');
    small.className = 'touch-small';
    for (const spec of BUTTONS) pad.append(this.button(...spec));
    for (const spec of SMALL) small.append(this.button(...spec));
    const pause = document.createElement('button');
    pause.type = 'button';
    pause.className = 'touch-pause';
    pause.textContent = 'II';
    pause.setAttribute('aria-label', 'Pause');
    pause.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onPause?.();
    });
    small.append(pause);
    this.root.append(pad, small);
    this.crouchButton = pad.querySelector('[data-code="KeyC"]');

    this.root.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', (e) => this.up(e));
  }

  button(label, code, kind, size) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `touch-button${size ? ` ${size}` : ''}`;
    b.textContent = label;
    b.dataset.code = code;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const { keys, pressed } = this.input;
      if (kind === 'toggle') {
        const on = !this.toggled.has(code);
        if (on) this.toggled.add(code); else this.toggled.delete(code);
        if (on) keys.add(code); else keys.delete(code);
        b.classList.toggle('on', on);
        pressed.add(code);
        return;
      }
      pressed.add(code);
      keys.add(code);
      this.held.set(e.pointerId, code);
      b.classList.add('on');
      b.setPointerCapture?.(e.pointerId);
    });
    const release = (e) => {
      const held = this.held.get(e.pointerId);
      if (held !== code) return;
      this.held.delete(e.pointerId);
      this.input.keys.delete(code);
      b.classList.remove('on');
    };
    b.addEventListener('pointerup', release);
    b.addEventListener('pointercancel', release);
    return b;
  }

  setEnabled(on) {
    if (on === this.enabled) return;
    this.enabled = on;
    document.body.classList.toggle('touch', on);
    if (!on) this.reset();
  }

  // Show the controls only while playing.
  setVisible(on) {
    const show = this.enabled && on;
    if (this.root.hidden === !show) return;
    this.root.hidden = !show;
    if (!show) this.reset();
  }

  // Let go of everything (pausing, menus).
  reset() {
    for (const code of [...this.held.values(), ...this.heldKeys, ...this.toggled]) this.input.keys.delete(code);
    this.held.clear();
    this.heldKeys.clear();
    this.toggled.clear();
    this.crouchButton?.classList.remove('on');
    for (const b of this.root.querySelectorAll('.touch-button.on')) b.classList.remove('on');
    this.stick = this.look = null;
    this.stickEl.hidden = true;
    this.input.stick = null;
  }

  down(e) {
    if (!this.enabled) return;
    e.preventDefault();
    const leftSide = e.clientX < window.innerWidth * 0.42 && e.clientY > window.innerHeight * 0.3;
    if (leftSide && !this.stick) {
      this.stick = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: 0, y: 0 };
      this.stickEl.hidden = false;
      this.stickEl.style.left = `${e.clientX}px`;
      this.stickEl.style.top = `${e.clientY}px`;
      this.knob.style.transform = 'translate(-50%, -50%)';
    } else if (!this.look) {
      this.look = { id: e.pointerId, x: e.clientX, y: e.clientY };
    }
  }

  move(e) {
    if (this.stick?.id === e.pointerId) {
      let dx = e.clientX - this.stick.x0;
      let dy = e.clientY - this.stick.y0;
      const len = Math.hypot(dx, dy);
      if (len > STICK_RADIUS) {
        dx *= STICK_RADIUS / len;
        dy *= STICK_RADIUS / len;
      }
      this.stick.x = dx / STICK_RADIUS;
      this.stick.y = dy / STICK_RADIUS;
      this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      this.updateStick();
    } else if (this.look?.id === e.pointerId) {
      this.input.mouseDX += (e.clientX - this.look.x) * LOOK_SPEED;
      this.input.mouseDY += (e.clientY - this.look.y) * LOOK_SPEED;
      this.look.x = e.clientX;
      this.look.y = e.clientY;
    }
  }

  up(e) {
    if (this.stick?.id === e.pointerId) {
      this.stick = null;
      this.stickEl.hidden = true;
      this.updateStick();
    } else if (this.look?.id === e.pointerId) {
      this.look = null;
    }
  }

  // The stick's reading, for walking (input.stick) and as keys (driving,
  // flying with noclip, and running when it's pushed all the way).
  updateStick() {
    const s = this.stick;
    const len = s ? Math.hypot(s.x, s.y) : 0;
    const { keys } = this.input;
    if (len < DEAD) {
      this.input.stick = s ? { x: 0, y: 0 } : null;
    } else {
      const k = (Math.min(1, len) - DEAD) / (1 - DEAD) / len;
      this.input.stick = { x: s.x * k, y: s.y * k };
    }
    const want = new Set();
    if (s) {
      if (s.y < -KEY_AT) want.add('KeyW');
      if (s.y > KEY_AT) want.add('KeyS');
      if (s.x < -KEY_AT) want.add('KeyA');
      if (s.x > KEY_AT) want.add('KeyD');
      if (len > RUN_AT) want.add('ShiftLeft');
    }
    for (const code of this.heldKeys) if (!want.has(code)) keys.delete(code);
    for (const code of want) keys.add(code);
    this.heldKeys = want;
  }
}
