// Makes the sound of a clock with a known beat. All randomness is seeded so failures repeat.
const rng = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
// o: sr, secs, bph, split (A's share), quiet (tock loudness / tick), extra (2nd sound: delay s, loudness), noise, jitter s, bangs per s, talk, change:{at,split}
function sim(o) {
  o = Object.assign({ sr: 48000, secs: 20, bph: 7200, split: .5, quiet: 1, extra: null, noise: .002, jitter: 0, bangs: 0, talk: 0, loud: .1, seed: 1 }, o);
  const R = rng(o.seed), G = () => Math.sqrt(-2 * Math.log(1 - R())) * Math.cos(6.2832 * R()), n = o.sr * o.secs | 0, x = new Float32Array(n), P = 7200 / o.bph;
  const click = (at, amp, f, decay) => { const i0 = Math.ceil(at * o.sr); for (let i = Math.max(0, i0); i < Math.min(n, i0 + o.sr * decay * 7); i++) { const t = i / o.sr - at; x[i] += amp * Math.exp(-t / decay) * (Math.sin(6.2832 * f * t) + .6 * Math.sin(6.2832 * f * 2.3 * t + 1) + .5 * G()); } };
  const T0 = R() * P; for (let k = 0, t0 = T0; t0 + k * P < o.secs; k++) {
    const t = t0 + k * P, sp = o.change && t > o.change.at ? o.change.split : o.split;
    [[t, 1, 2600], [t + sp * P, o.quiet, 2100]].forEach(([at, a, f], s) => { at += G() * o.jitter; click(at, o.loud * a * (1 + .15 * G()), f, .004); if (o.extra) click(at + o.extra[0] * (1 + .03 * G()), o.loud * a * o.extra[1] * (1 + .4 * (R() - .5)) * (s ? 1.3 : 1), f * 1.4, .006); });
  }
  for (let i = 0; i < o.bangs * o.secs; i++) click(R() * o.secs, o.loud * (.5 + 2 * R()), 700 + 3000 * R(), .005 + .02 * R());
  let lp = 0; for (let i = 0; i < n; i++) { lp += .02 * (G() - lp); x[i] += o.noise * G() + o.noise * 8 * lp; }
  // speech-like syllables at irregular moments
  if (o.talk) for (let at = R() * .3; at < o.secs; at += .12 + .25 * R() + (R() < .12 ? .8 * R() : 0)) { const len = .08 + .12 * R(), f = 120 + 60 * R(), a = o.talk * (.4 + R());
    for (let i = at * o.sr | 0; i < Math.min(n, (at + len) * o.sr); i++) { const u = (i / o.sr - at) / len; x[i] += a * Math.sin(Math.PI * u) * (Math.sin(6.2832 * 1300 * i / o.sr + 3 * Math.sin(6.2832 * f * i / o.sr)) + .5 * G()); } }
  x.t0 = T0; return x;
}
module.exports = { sim, rng };
