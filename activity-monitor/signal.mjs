export const GAP_MS = 400;

// Baseline removal from a scalar norm, not a 3D gravity-vector estimate.
export class SignalProcessor {
  constructor(tauSeconds = 1) {
    this.tauSeconds = tauSeconds;
    this.reset();
  }
  reset() {
    this.baseline = null;
    this.lastTime = null;
  }
  push({ t, x, y, z }) {
    const raw = Math.hypot(x, y, z);
    const dt = this.lastTime === null ? 0 : t - this.lastTime;
    const gap = this.lastTime === null || dt > GAP_MS || dt <= 0;
    if (gap) this.baseline = raw;
    else this.baseline += (1 - Math.exp(-dt / (1000 * this.tauSeconds))) * (raw - this.baseline);
    this.lastTime = t;
    return { t, raw, centered: raw - this.baseline, gap };
  }
}

// Deliberately synthetic. Used only by the monitor's explicitly selected DEMO mode.
export function demoSample(t) {
  const seconds = t / 1000;
  const moving = seconds % 16 >= 4 && seconds % 16 < 12;
  return {
    t,
    x: moving ? 0.8 * Math.sin(seconds * 11) : 0,
    y: moving ? 0.5 * Math.cos(seconds * 8) : 0,
    z: 9.81 + (moving ? 1.8 * Math.sin(seconds * 12) + 0.45 * Math.sin(seconds * 24) : 0.025 * Math.sin(seconds * 7)),
  };
}
