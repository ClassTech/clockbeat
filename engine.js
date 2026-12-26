/* Hears a clock: finds its beat, how evenly tick and tock are spaced, and its rate. No page or microphone code here.
   Sound -> Envelope (loudness 2000 times a second, low rumble removed) -> Beat (the measurements).
   A = one swing's sound, B = the other's. One full swing cycle (P) holds one of each. */
'use strict';
var Clock = (function () {
  class Envelope {
    constructor(sampleRate) {
      this.hop = Math.round(sampleRate / 2000); this.rate = sampleRate / this.hop; this.sum = 0; this.n = 0;
      const w = 2 * Math.PI * 1000 / sampleRate, c = Math.cos(w);   /* two high-pass stages at 1 kHz */
      this.f = [0.541, 1.307].map(q => { const a = Math.sin(w) / (2 * q), k = 1 + a; return { b: (1 + c) / 2 / k, a1: -2 * c / k, a2: (1 - a) / k, x1: 0, x2: 0, y1: 0, y2: 0 }; });
    }
    /* samples in, array of loudness values out */
    process(x) {
      const out = [];
      for (let i = 0; i < x.length; i++) {
        let v = x[i];
        for (const f of this.f) { const y = f.b * (v - 2 * f.x1 + f.x2) - f.a1 * f.y1 - f.a2 * f.y2; f.x2 = f.x1; f.x1 = v; f.y2 = f.y1; f.y1 = y; v = y; }
        this.sum += v * v;
        if (++this.n === this.hop) { out.push(Math.sqrt(this.sum / this.hop)); this.sum = 0; this.n = 0; }
      }
      return out;
    }
  }

  const median = a => { const b = Array.from(a).sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
  const peak = (y0, y1, y2) => { const d = y0 - 2 * y1 + y2; return d < 0 ? Math.max(-.5, Math.min(.5, (y0 - y2) / (2 * d))) : 0; };
  const mod = (x, m) => ((x % m) + m) % m;
  const KEEP = 16, D = 4;   /* seconds of sound analysed; coarse step for finding the period */

  class Beat {
    constructor(rate) { this.fr = rate; this.ring = new Float32Array(Math.ceil(rate * KEEP)); this.count = 0; this.reset(); }
    reset() { this.beats = []; this.refA = null; this.left = null; this.P = 0; this.miss = 0; this.guess = 0; }
    push(v) { for (let i = 0; i < v.length; i++) this.ring[this.count++ % this.ring.length] = v[i]; }

    /* sharp rises in loudness, measured against the room's own noise so quiet clocks and loud ones look alike */
    onsets() {
      const N = Math.min(this.count, this.ring.length), L = this.ring.length, s = this.count - N, e = new Float32Array(N), o = new Float32Array(N);
      for (let i = 0; i < N; i++) e[i] = this.ring[(s + i) % L];
      const pick = []; for (let i = 0; i < N; i += 7) pick.push(e[i]);
      pick.sort((a, b) => a - b); const floor = Math.max(pick[pick.length * .4 | 0], 1e-7);
      const g = new Float32Array(N);
      for (let i = 1; i < N - 1; i++) g[i] = Math.log(1 + (e[i - 1] + e[i] + e[i + 1]) / (9 * floor));
      for (let i = 4; i < N; i++) o[i] = Math.max(0, g[i] - g[i - 4]);
      return { o, start: s, N, floor, top: pick[pick.length - 1 - (pick.length * .002 | 0)] };
    }

    /* target: expected beats per hour, or 0 to work it out */
    analyse(target) {
      if (this.count < this.fr * 3) return { state: 'listening' };
      const { o, start, N, floor, top } = this.onsets(), fr = this.fr, level = top / floor;
      const M = N / D | 0, d = new Float32Array(M); let mean = 0;
      for (let i = 0; i < M; i++) { let v = 0; for (let k = 0; k < D; k++) v += o[i * D + k]; d[i] = v; }
      const q = new Float32Array(M); for (let i = 1; i < M - 1; i++) { q[i] = d[i - 1] + 2 * d[i] + d[i + 1]; mean += q[i]; } mean /= M;
      for (let i = 0; i < M; i++) q[i] -= mean;
      const fd = fr / D, cache = {};
      const r = lag => { if (cache[lag] !== undefined) return cache[lag]; let v = 0; const n = M - lag; if (n < 50) return 0; for (let i = 0; i < n; i++) v += q[i] * q[i + lag]; return cache[lag] = v / n; };
      const r0 = r(0) || 1e-9;
      const top1 = (a, b) => { let m = a; for (let l = a; l <= b; l++) if (r(l) > r(m)) m = l; return m; };
      let P;
      if (target) { const p = 7200 / target * fd; if (p > M * .6) return { state: 'listening', level }; P = top1(Math.round(p * .93), Math.round(p * 1.07)); }
      else {
        const lo = Math.round(.15 * fd), hi = Math.min(Math.round(4.1 * fd), M * .55 | 0), m = top1(lo, hi);
        for (P = lo + 1; P < m; P++) if (r(P) >= .75 * r(m) && r(P) >= r(P - 1) && r(P) >= r(P + 1)) break;
      }
      /* speech reaches about .17; a clock the user has named needs less proof */
      if (r(P) / r0 < (target ? .12 : .18)) return this.lost(level);
      const refine = p => { /* the same peak many cycles later pins the period down */
        for (let m = 1; m * p < M * .6; m *= 2) { const c = m * p, w = Math.max(3, Math.round(m === 1 ? .01 * p : 4)), k = top1(Math.max(1, Math.round(c - w)), Math.round(c + w)); p = (k + peak(r(k - 1), r(k), r(k + 1))) / m; }
        return p; };
      let p = refine(P) * D;
      const span = q => Math.min(N, Math.max(5 * fr, 5 * q));
      const fold = q => { const n = Math.round(q), F = new Float32Array(n), from = N - span(q) | 0; for (let i = from; i < N; i++) F[mod(i, q) / q * n | 0] += o[i]; return F; };
      const smooth = (F, w) => { const n = F.length, S = new Float32Array(n); let v = 0; for (let i = -w; i <= w; i++) v += F[mod(i, n)]; for (let i = 0; i < n; i++) { S[i] = v; v += F[(i + w + 1) % n] - F[mod(i - w, n)]; } return S; };
      const two = q => { const F = fold(q), S = smooth(F, Math.round(.006 * fr)), n = S.length, base = median(S); let a = 0, b = -1;
        for (let i = 0; i < n; i++) if (S[i] > S[a]) a = i;
        for (let i = Math.ceil(n * .15); i < n * .85; i++) { const j = (a + i) % n; if (b < 0 || S[j] > S[b]) b = j; }
        return { F, a, b, ratio: (S[b] - base) / (S[a] - base || 1e-9) }; };
      let t = two(p);
      if (!target && t.ratio < .3) { if (2 * p > N * .55) return { state: 'listening', level }; p = refine(2 * p / D) * D; t = two(p); }
      if (p < .3 * fr) { p = refine(2 * p / D) * D; t = two(p); }   /* no clock beats that fast: this was one beat, not two */

      /* line up tick against tock by their whole shape, not just the loudest click */
      const n = t.F.length, pre = Math.round(.012 * fr), post = Math.round(Math.min(.06 * fr, .1 * p)), reach = Math.round(Math.min(.06 * fr, .08 * p));
      const S = smooth(t.F, 2); let best = -1, off = 0; const c = [];
      for (let k = -reach; k <= reach; k++) { let v = 0; for (let x = -pre; x < post; x++) v += S[mod(t.a + x, n)] * S[mod(t.b + k + x, n)]; c.push(v); if (v > best) { best = v; off = k; } }
      const T = new Float32Array(pre + post); let tm = 0;
      for (let x = 0; x < pre + post; x++) { T[x] = S[mod(t.a + x - pre, n)] + S[mod(t.b + off + x - pre, n)]; tm += T[x]; } tm /= T.length; for (let x = 0; x < T.length; x++) T[x] -= tm;
      let a = t.a / n * p, b = (t.b + off) / n * p;
      /* keep calling the same swing A from one look to the next */
      if (this.refA !== null) { const ph = x => { const z = mod(start + x - this.refA, p); return Math.min(z, p - z); }; if (ph(b) < ph(a)) [a, b] = [b, a]; }

      /* time every beat against that shape */
      const hits = [], look = Math.round(Math.min(.06 * fr, .07 * p)), from = N - span(p);
      const time = (at, side) => { const c0 = Math.round(at); if (c0 - look - pre - 1 < 0 || c0 + look + post + 1 >= N) return;
        const v = []; let m = 1; for (let k = -look; k <= look; k++) { let s = 0; for (let x = 0; x < T.length; x++) s += T[x] * o[c0 + k + x - pre]; v.push(s); }
        for (let k = 1; k < v.length - 1; k++) if (v[k] > v[m]) m = k;
        hits.push({ t: c0 + m - look + peak(v[m - 1], v[m], v[m + 1]), side, s: v[m] }); };
      const first = Math.floor(from / p) * p;   /* phases are counted from sample 0 of the window */
      for (let z = first; z < N; z += p) { time(z + a, 0); time(z + b, 1); }
      hits.sort((x, y) => x.t - y.t); if (hits.length < 5) return { state: 'listening', level };
      const ms = median(hits.map(h => h.s)), ok = hits.filter(h => h.s > .3 * ms), S2 = [], per = [];
      for (let i = 0; i < ok.length; i++) for (let j = i + 1, near = false; j < Math.min(ok.length, i + 4); j++) {
        const u = ok[i], w = ok[j];
        if (u.side === w.side && Math.abs(w.t - u.t - p) < .1 * p) per.push(w.t - u.t);
        if (!near && u.side !== w.side && w.t - u.t < p * .95) { S2.push(u.side ? 1 - (w.t - u.t) / p : (w.t - u.t) / p); near = true; } }
      if (S2.length < 4 || per.length < 2) return this.lost(level);
      const recent = S2.slice(-10), split = median(recent), wob = median(recent.map(x => Math.abs(x - split))) * p / fr * 1000;
      if (wob > Math.min(20, .015 * p / fr * 1000)) return this.lost(level);
      /* believe a period only when two looks in a row agree; a different one starts the record again */
      const agrees = this.guess && Math.abs(p / this.guess - 1) < .01; this.guess = p;
      if (!agrees) { this.beats = []; if (this.P && Math.abs(p / this.P - 1) > .03) { this.P = 0; this.refA = null; this.left = null; } return { state: 'listening', level }; }
      const lastA = ok.filter(h => !h.side).pop(); if (lastA) this.refA = start + lastA.t;
      this.miss = 0; this.P = p; this.log(ok, start, p);
      const bph = 7200 * fr / p; let long = this.longRate();
      /* clock was adjusted: the long average no longer describes it */
      if (long && (Math.abs(long.split - split) > .006 + 2 * wob / 1000 * fr / p || Math.abs(long.bph / bph - 1) > .004)) { this.beats = this.beats.slice(-4); long = null; }
      const res = { state: 'locked', level, clear: r(P) / r0, period: p / fr, bph: long ? long.bph : bph, over: long ? long.over : 0, split, wobble: wob,
        diff: Math.abs(2 * split - 1) * p / fr * 1000 };
      if (this.left !== null) res.leftShare = this.left === 0 ? split : 1 - split;
      return res;
    }
    lost(level) { if (++this.miss > 6) this.reset(); return { state: 'searching', level }; }

    /* one entry per beat heard: {t frames, side, j running half-cycle number} */
    log(ok, start, p) {
      for (const h of ok) {
        const t = start + h.t, z = this.beats[this.beats.length - 1];
        if (z && t < z.t + .12 * p) continue;
        let j = h.side;
        if (z) { const same = h.side === z.side, k = same ? 2 * Math.round((t - z.t) / p) : 2 * Math.floor((t - z.t) / p) + 1; j = z.j + k; if (t - z.t > 6 * p || k < 1) { this.beats = []; j = h.side; } }
        this.beats.push({ t, side: h.side, j });
      }
      if (this.beats.length > 6000) this.beats.splice(0, 1000);
      /* a real change of rate (bob moved, pendulum nudged) starts the long average again */
      const L = this.beats, q = L[L.length - 1], f = this.line(L); if (f && L.length > 24 && Math.abs(q.t - f.at(q)) > .08 * p) this.beats = L.slice(-6);
    }
    /* best straight line through the beats, letting tick and tock sit apart */
    line(L) {
      const g = [0, 1].map(s => L.filter(b => b.side === s)); let sx = 0, sy = 0; const mj = [], mt = [];
      if (g[0].length < 3 || g[1].length < 3) return null;
      g.forEach((v, s) => { mj[s] = v.reduce((a, b) => a + b.j, 0) / v.length; mt[s] = v.reduce((a, b) => a + (b.t - L[0].t), 0) / v.length; v.forEach(b => { sx += (b.j - mj[s]) ** 2; sy += (b.j - mj[s]) * (b.t - L[0].t - mt[s]); }); });
      const k = sy / sx; return { k, at: b => L[0].t + mt[b.side] + k * (b.j - mj[b.side]) };
    }
    longRate() {
      const L = this.beats; if (L.length < 12) return null; const f = this.line(L);
      return f && { bph: 3600 * this.fr / f.k, split: (f.at({ side: 1, j: 1 }) - f.at({ side: 0, j: 0 })) / f.k / 2, over: (L[L.length - 1].t - L[0].t) / this.fr };
    }
    /* the pendulum was at its far left at this moment (frames): the gap between beats that holds it is the left swing */
    markLeft(t) {
      if (this.refA === null || !this.P) return false;
      const A = this.beats.filter(b => !b.side).pop(), B = this.beats.filter(b => b.side).pop(); if (!A || !B) return false;
      this.left = mod(t - A.t, this.P) < mod(B.t - A.t, this.P) ? 0 : 1; return true;
    }
  }
  return { Envelope, Beat, median };
})();
if (typeof module !== 'undefined') module.exports = Clock; else globalThis.Clock = Clock;
