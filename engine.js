/* Hears a clock: finds its beat, how evenly tick and tock are spaced, and its rate. No page or microphone code here.
   Sound -> Envelope (loudness 2000 times a second in several pitch ranges, since wood passes a thump and air a click) -> Beat (the measurements).
   A = one swing's sound, B = the other's. One full swing cycle (P) holds one of each. */
'use strict';
var Clock = (function () {
  /* pitch ranges in Hz, each two filter stages at either end: everything above 1 kHz, then thump, knock, click, tick */
  const BANDS = [[1000, 0], [150, 600], [500, 1800], [1800, 5000], [5000, 0]], NB = BANDS.length;
  class Envelope {
    constructor(sampleRate) {
      this.hop = Math.round(sampleRate / 2000); this.rate = sampleRate / this.hop; this.n = 0; this.sum = new Float64Array(NB);
      const pass = (hz, high) => [0.541, 1.307].map(q => { const w = 2 * Math.PI * hz / sampleRate, c = Math.cos(w), a = Math.sin(w) / (2 * q), k = 1 + a, b = (high ? 1 + c : 1 - c) / 2 / k;
        return { b, m: high ? -2 : 2, a1: -2 * c / k, a2: (1 - a) / k, x1: 0, x2: 0, y1: 0, y2: 0 }; });
      this.f = BANDS.map(([lo, hi]) => pass(lo, true).concat(hi ? pass(hi, false) : []));
    }
    /* samples in; out come NB loudness values for each moment, one per pitch range */
    process(x) {
      const out = [];
      for (let i = 0; i < x.length; i++) {
        for (let b = 0; b < NB; b++) {
          let v = x[i];
          for (const f of this.f[b]) { const y = f.b * (v + f.m * f.x1 + f.x2) - f.a1 * f.y1 - f.a2 * f.y2; f.x2 = f.x1; f.x1 = v; f.y2 = f.y1; f.y1 = y; v = y; }
          this.sum[b] += v * v;
        }
        if (++this.n === this.hop) { for (let b = 0; b < NB; b++) { out.push(Math.sqrt(this.sum[b] / this.hop)); this.sum[b] = 0; } this.n = 0; }
      }
      return out;
    }
  }

  /* how well a signal matches itself at every delay, by Fourier transform */
  const FN = 32768, COS = new Float64Array(FN / 2), SIN = new Float64Array(FN / 2);
  for (let i = 0; i < FN / 2; i++) { COS[i] = Math.cos(2 * Math.PI * i / FN); SIN[i] = Math.sin(2 * Math.PI * i / FN); }
  function fft(a, b) {
    for (let i = 1, j = 0; i < FN; i++) { let k = FN >> 1; for (; j & k; k >>= 1) j ^= k; j ^= k; if (i < j) { let t = a[i]; a[i] = a[j]; a[j] = t; t = b[i]; b[i] = b[j]; b[j] = t; } }
    for (let L = 2; L <= FN; L <<= 1) { const h = L >> 1, st = FN / L;
      for (let i = 0; i < FN; i += L) for (let k = 0, m = i + h, u = i, t = 0; k < h; k++, m++, u++, t += st) {
        const c = COS[t], s = SIN[t], x = a[m] * c + b[m] * s, y = b[m] * c - a[m] * s; a[m] = a[u] - x; b[m] = b[u] - y; a[u] += x; b[u] += y; } }
  }
  /* two signals at a time, one in each half of the complex numbers */
  function likeness(q1, q2, lags) {
    const a = new Float64Array(FN), b = new Float64Array(FN), M = q1.length; a.set(q1); b.set(q2); fft(a, b);
    for (let i = 0; i <= FN / 2; i++) { const j = (FN - i) % FN, p = (a[i] + a[j]) / 2, q = (b[i] - b[j]) / 2, u = (b[i] + b[j]) / 2, v = (a[j] - a[i]) / 2; a[i] = a[j] = p * p + q * q; b[i] = b[j] = u * u + v * v; }
    fft(a, b); const out = [new Float32Array(lags), new Float32Array(lags)];
    for (let i = 0; i < lags; i++) { out[0][i] = a[i] / FN / (M - i); out[1][i] = b[i] / FN / (M - i); } return out;
  }

  const median = a => { const b = Array.from(a).sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
  const peak = (y0, y1, y2) => { const d = y0 - 2 * y1 + y2; return d < 0 ? Math.max(-.5, Math.min(.5, (y0 - y2) / (2 * d))) : 0; };
  const mod = (x, m) => ((x % m) + m) % m;
  /* how much proof is asked for, set from simulated clocks, speech, knocks and hum: SURE and MEAN, the repeating pattern against chance;
     DIRECT, share of rival moments a tick must outdo to be timed by itself; RANK and WEAK, the same proof for faint clocks */
  const SURE = 9, MEAN = .02, DIRECT = .9, RANK = 4.5, WEAK = 4.5;
  const KEEP = 24, D = 4;   /* seconds of sound analysed; coarse step for finding the period */

  class Beat {
    constructor(rate) { this.fr = rate; this.len = Math.ceil(rate * KEEP); this.ring = Array.from({ length: NB }, () => new Float32Array(this.len)); this.count = 0; this.reset(); }
    reset() { this.beats = []; this.refA = null; this.left = null; this.P = 0; this.miss = 0; this.guess = 0; this.way = -1; }
    push(v) { for (let i = 0; i < v.length; i += NB, this.count++) for (let b = 0; b < NB; b++) this.ring[b][this.count % this.len] = v[i + b]; }

    /* sharp rises in loudness, measured against the room's own noise so quiet clocks and loud ones look alike */
    onsets(ring, w) {
      const N = Math.min(this.count, this.len), L = this.len, s = this.count - N, e = new Float32Array(N), o = new Float32Array(N), g = new Float32Array(N), h = w >> 1;
      for (let i = 0, k = s % L; i < N; i++) { e[i] = ring[k]; if (++k === L) k = 0; }
      const pick = new Float32Array(Math.ceil(N / 7)); for (let i = 0, k = 0; i < N; i += 7) pick[k++] = e[i];
      pick.sort(); const floor = Math.max(pick[pick.length * .4 | 0], 1e-7);
      let v = 0; for (let i = 0; i < w - 1; i++) v += e[i];
      for (let i = h; i < N - h; i++) { v += e[i + h]; g[i] = Math.log(1 + Math.max(0, v) / (3 * w * floor)); v -= e[i - h]; }
      for (let i = w + 1; i < N - h; i++) o[i] = Math.max(0, g[i] - g[i - w - 1]);
      return { o, level: pick[pick.length - 1 - (pick.length * .002 | 0)] / floor };
    }

    /* one way of listening: its onsets thinned out, their likeness at every delay, and the period that repeats best.
       A clock matches itself after one cycle, two, three...; speech and knocks do not. */
    thin(o, N) {
      const M = N / D | 0, d = new Float32Array(M), q = new Float32Array(M); let mean = 0;
      for (let i = 0; i < M; i++) { let v = 0; for (let k = 0; k < D; k++) v += o[i * D + k]; d[i] = v; }
      for (let i = 1; i < M - 1; i++) { q[i] = d[i - 1] + 2 * d[i] + d[i + 1]; mean += q[i]; } mean /= M;
      let sd = 0; for (let i = 0; i < M; i++) { q[i] -= mean; sd += q[i] * q[i]; } sd = Math.sqrt(sd / M) || 1e-9;
      const cap = 6 * sd; for (let i = 0; i < M; i++) if (q[i] > cap) q[i] = cap;   /* one loud knock must not outweigh many ticks */
      return { o, q, sd };
    }
    listen({ o }, r, M, target) {
      const fd = this.fr / D, r0 = r[0] || 1e-9, p0 = target ? 7200 / target * fd : 0;
      const lo = target ? p0 * .93 : .15 * fd, hi = target ? Math.min(p0 * 1.07, M * .6) : Math.min(4.1 * fd, M * .55), n = Math.max(0, Math.ceil((hi - lo) * 4)), z = new Float32Array(n), kk = new Uint8Array(n);
      let best = 0, sum = 0;
      for (let i = 0; i < n; i++) { const p = lo + i / 4, K = Math.min(8, Math.floor(M * .69 / p)); let v = 0; for (let k = 1; k <= K; k++) v += r[Math.round(k * p)]; kk[i] = K; z[i] = v / r0 / Math.sqrt(K); if (z[i] > z[best]) best = i; }
      /* how large such matches get by chance in this very sound */
      const c = []; for (let l = Math.round(.15 * fd); l < r.length; l += 3) c.push(Math.abs(r[l])); const chance = median(c) / r0 / .6745 || 1e-9;
      return { o, r, r0, lo, z, kk, best, sure: n ? z[best] / chance : 0, mean: n ? z[best] / Math.sqrt(kk[best]) : 0 };
    }

    /* target: expected beats per hour, or 0 to work it out */
    analyse(target) {
      if (this.count < this.fr * 3) return { state: 'listening' };
      const N = Math.min(this.count, this.len), start = this.count - N, fr = this.fr, fd = fr / D, M = N / D | 0;
      if (target && 7200 / target * fd > M * .6) return { state: 'listening', level: 9 };
      const raw = this.ring.map((x, b) => this.onsets(x, b === 1 ? 7 : b === 2 ? 5 : 3)), level = Math.max(...raw.map(x => x.level)), thin = raw.map(x => this.thin(x.o, N));
      const all = new Float32Array(N); for (let b = 1; b < NB; b++) { const o = thin[b].o, k = 1 / thin[b].sd; for (let i = 0; i < N; i++) all[i] += o[i] * k; } thin.push(this.thin(all, N));
      const ways = []; for (let i = 0; i < thin.length; i += 2) { const r2 = likeness(thin[i].q, thin[i + 1].q, Math.floor(M * .7)); ways.push(this.listen(thin[i], r2[0], M, target), this.listen(thin[i + 1], r2[1], M, target)); }
      /* stay with one way of listening unless another is clearly better */
      let w = 0; ways.forEach((x, i) => { if (x.sure * (i === this.way ? 1.25 : 1) > ways[w].sure * (w === this.way ? 1.25 : 1)) w = i; });
      const W = ways[w], o = W.o, r = l => W.r[l] || 0, r0 = W.r0; this.look = { way: w, sure: Math.round(W.sure), level: Math.round(level) };
      const top1 = (a, b) => { let m = a; for (let l = a; l <= b; l++) if (r(l) > r(m)) m = l; return m; };
      if (W.sure < SURE || W.mean < MEAN) return this.lost(level);
      this.way = w;
      /* the shortest period that explains it nearly as well as the best one */
      let P = W.best; const each = i => W.z[i] / Math.sqrt(W.kk[i]);
      if (!target) for (let i = 1; i < W.best; i++) if (each(i) >= .75 * each(W.best) && W.z[i] >= W.z[i - 1] && W.z[i] >= W.z[i + 1]) { P = i; break; }
      P = Math.round(W.lo + P / 4); P = top1(P - 1, P + 1);
      const refine = p => { /* the same peak many cycles later pins the period down */
        for (let m = 1; m * p < M * .6; m *= 2) { const c = m * p, w = Math.max(3, Math.round(m === 1 ? .01 * p : 4)), k = top1(Math.max(1, Math.round(c - w)), Math.round(c + w)); p = (k + peak(r(k - 1), r(k), r(k + 1))) / m; }
        return p; };
      /* a plain clock shows in the last few seconds; if a knock spoils those, or it is faint, use everything */
      const x = { o, N, start, p: refine(P) * D, refine, target, level, clear: W.mean, sure: W.sure };
      return (W.mean >= .3 && this.measure(x, true)) || this.measure(x, false) || this.lost(level);
    }

    /* period known: find tick and tock within it and time them. Nothing returned means it did not hold together */
    measure({ o, N, start, p, refine, target, level, clear, sure }, plain) {
      const fr = this.fr, known = sure >= 35 && this.P > 0 && Math.abs(p / this.P - 1) < .01;   /* already hearing this clock: real ones wander, so ask less to keep a strong one */
      const span = q => Math.min(N, Math.max(5 * fr, 5 * q));
      const fold = q => { const n = Math.round(q), F = new Float32Array(n), from = plain ? N - span(q) | 0 : N - Math.floor(N / q) * q | 0; for (let i = from; i < N; i++) F[mod(i, q) / q * n | 0] += o[i]; return F; };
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
      /* does each expected tick outdo other moments of its own swing? sure ones score far above chance, stray knocks do not */
      const stands = from => { const g = c0 => { let best = 0; for (let k = -4; k <= 4; k += 2) { let v = 0; for (let x = 0; x < T.length; x++) v += T[x] * o[c0 + k + x - pre]; if (v > best) best = v; } return best; };
        const others = []; for (let k = 0; k < 16; k++) { const c = k / 16 * p, far = y => { const z = mod(c - y, p); return Math.min(z, p - z); }; if (Math.min(far(a), far(b)) > .07 * p) others.push(c); }
        let sum = 0, n = 0; for (let z = Math.floor(from / p) * p; z < N; z += p) { if (z - pre - 9 < from || z + p + post + 9 > N) continue;
          const c = others.map(y => g(Math.round(z + y))); for (const y of [a, b]) { const v = g(Math.round(z + y)); let w = 0; for (const u of c) w += v > u ? 1 : v === u ? .5 : 0; sum += w / c.length; n++; } }
        return n ? { rank: sum / n, n } : { rank: 0, n: 1 }; };
      const st = stands(from), direct = st.rank >= (known ? .75 : plain ? .85 : DIRECT);
      const ms = median(hits.map(h => h.s)), ok = hits.filter(h => h.s > .3 * ms), S2 = [], per = [];
      for (let i = 0; i < ok.length; i++) for (let j = i + 1, near = false; j < Math.min(ok.length, i + 4); j++) {
        const u = ok[i], w = ok[j];
        if (u.side === w.side && Math.abs(w.t - u.t - p) < .1 * p) per.push(w.t - u.t);
        if (!near && u.side !== w.side && w.t - u.t < p * .95) { S2.push(u.side ? 1 - (w.t - u.t) / p : (w.t - u.t) / p); near = true; } }
      const faint = () => { const s = stands(0), z = (s.rank - .5) / .29 * Math.sqrt(s.n); return s.n < 12 || z < RANK ? null : this.faint(o, N, start, p, a, b, T, pre, level, clear); };
      if (!direct) return faint();
      if (S2.length < 4 || per.length < 2) return faint();
      const recent = S2.slice(-10), split = median(recent), wob = median(recent.map(x => Math.abs(x - split))) * p / fr * 1000;
      if (wob > (plain || known ? Math.min(20, .015 * p / fr * 1000) : Math.min(6, .005 * p / fr * 1000))) return faint();
      /* believe a period only when looks in a row agree; a different one starts the record again */
      const agrees = this.agree(p, .01, plain ? 0 : 2);
      if (!agrees) { this.beats = []; if (this.P && Math.abs(p / this.P - 1) > .03) { this.P = 0; this.refA = null; this.left = null; } return { state: 'listening', level }; }
      const lastA = ok.filter(h => !h.side).pop(); if (lastA) this.refA = start + lastA.t;
      this.miss = 0; this.P = p; this.split = split; this.log(ok, start, p);
      const bph = 7200 * fr / p; let long = this.longRate();
      /* clock was adjusted: the long average no longer describes it */
      if (long && (Math.abs(long.split - split) > .006 + 2 * wob / 1000 * fr / p || Math.abs(long.bph / bph - 1) > .004)) { this.beats = this.beats.slice(-4); long = null; }
      const res = { state: 'locked', level, clear, period: p / fr, bph: long ? long.bph : bph, over: long ? long.over : 0, split, wobble: wob,
        diff: Math.abs(2 * split - 1) * p / fr * 1000 };
      if (this.left !== null) res.leftShare = this.left === 0 ? split : 1 - split;
      return res;
    }
    /* Ticks too faint to time one by one: add up many cycles so the noise averages out. The older and the newer half of the
       sound must each show both ticks, in the same places, or it is not believed. */
    faint(o, N, start, p, a, b, T, pre, level, clear) {
      const fr = this.fr, same = this.P > 0 && Math.abs(p / this.P - 1) < .01; if (N < 10 * fr || N < 8 * p) return null;
      const n = Math.round(p), reach = Math.round(Math.min(.03 * fr, .05 * p)), got = [];
      for (let h = 0; h < 2; h++) {
        const F = new Float32Array(n), S = new Float32Array(n), whole = Math.floor(N / 2 / p) * p, from = h ? N - whole : 0, to = from + whole;
        for (let i = Math.ceil(from); i < to && i < N; i++) F[Math.min(n - 1, mod(i, p) / p * n | 0)] += o[i];
        for (let i = 0; i < n; i++) { let v = 0; for (let x = 0; x < T.length; x++) v += T[x] * F[mod(i + x - pre, n)]; S[i] = v; }
        const mid = median(S), dev = median(S.map(x => Math.abs(x - mid))) / .6745 || 1e-9;
        const near = c => { let m = 0, best = -1e9; const at = Math.round(c / p * n); for (let k = -reach; k <= reach; k++) { const v = S[mod(at + k, n)]; if (v > best) { best = v; m = k; } }
          const z = at + m; return { at: (z + peak(S[mod(z - 1, n)], S[mod(z, n)], S[mod(z + 1, n)])) / n * p, sure: (best - mid) / dev, edge: Math.abs(m) === reach }; };
        got.push([near(a), near(b)]);
      }
      const sp = got.map(g => mod(g[1].at - g[0].at, p) / p), weak = Math.min(...got.map(g => Math.min(g[0].sure, g[1].sure)));
      if (weak < WEAK || got.some(g => g[0].edge || g[1].edge) || Math.abs(sp[0] - sp[1]) > (same && weak >= 7 ? .02 : .008)) return null;
      const agrees = this.agree(p, .003, 2); this.beats = [];
      if (!agrees) { if (this.P && Math.abs(p / this.P - 1) > .03) { this.P = 0; this.refA = null; this.left = null; } return { state: 'listening', level }; }
      const split = (sp[0] + sp[1]) / 2, A = got[1][0].at; this.refA = start + A + Math.floor((N - A) / p) * p; this.miss = 0; this.P = p;
      const res = { state: 'locked', faint: true, level, clear, period: p / fr, bph: 7200 * fr / p, over: N / fr, split, wobble: Math.abs(sp[0] - sp[1]) * p / fr * 1000, diff: Math.abs(2 * split - 1) * p / fr * 1000 };
      if (this.left !== null) res.leftShare = this.left === 0 ? split : 1 - split;
      this.split = split; return res;
    }
    /* has the same period been found look after look, for this many seconds? */
    agree(p, within, secs) {
      const same = this.guess && Math.abs(p / this.guess - 1) < within; this.guess = p; if (!same) this.since = this.count;
      return same && (this.P > 0 && Math.abs(p / this.P - 1) < within || this.count - this.since >= secs * this.fr);
    }
    lost(level) { this.guess = 0; if (++this.miss > 6) this.reset(); return { state: 'searching', level }; }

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
      this.left = mod(t - this.refA, this.P) < this.split * this.P ? 0 : 1; return true;
    }
  }
  return { Envelope, Beat, median };
})();
if (typeof module !== 'undefined') module.exports = Clock; else globalThis.Clock = Clock;
