// Full-screen effects: fade to/from black and the hazard suit visor frame.
// Fades advance in update(), so they follow game time.
export class ScreenFx {
  constructor() {
    this.fadeEl = document.getElementById('fade');
    this.visorEl = document.getElementById('visor');
    this.flashEl = document.getElementById('flash');
    this.hurtEl = document.getElementById('hurt');
    this.hurtTime = 0;
    this.opacity = 0;
    this.fading = null;
    this.flashTime = 0;
    this.flashDuration = 1;
  }

  // A burst of color that fades out.
  flash(color, seconds = 0.6) {
    this.flashEl.style.background = color;
    this.flashTime = this.flashDuration = seconds;
  }

  // Hit: the screen edges glow red, fading over a moment.
  hurt(strength = 1) {
    this.hurtTime = Math.max(this.hurtTime, 0.7 * strength);
  }

  // Fade to opacity (0 = clear, 1 = black) over the given seconds.
  fade(opacity, seconds = 0.6) {
    this.fading?.resolve();
    if (seconds <= 0) {
      this.fading = null;
      this.setOpacity(opacity);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.fading = { from: this.opacity, to: opacity, duration: seconds, t: 0, resolve };
    });
  }

  update(dt) {
    this.flashTime = Math.max(0, this.flashTime - dt);
    this.flashEl.style.opacity = String(0.6 * (this.flashTime / this.flashDuration));
    this.hurtTime = Math.max(0, this.hurtTime - dt);
    if (this.hurtEl) this.hurtEl.style.opacity = String(Math.min(1, this.hurtTime / 0.4));
    const f = this.fading;
    if (!f) return;
    f.t = Math.min(f.duration, f.t + dt);
    this.setOpacity(f.from + (f.to - f.from) * (f.t / f.duration));
    if (f.t >= f.duration) {
      this.fading = null;
      f.resolve();
    }
  }

  setOpacity(value) {
    this.opacity = value;
    this.fadeEl.style.opacity = String(value);
  }

  setVisor(on) {
    this.visorEl.hidden = !on;
  }
}
