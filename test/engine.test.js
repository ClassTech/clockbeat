// node test/engine.test.js <shard> <shards>     (test/run.sh runs all shards side by side)
const { Envelope, Beat } = require('../engine.js'), { sim, rng } = require('./sim.js'), { sim2 } = require('./case.js');
const [shard, shards] = [+process.argv[2] || 0, +process.argv[3] || 1], cases = [];
const add = (kind, o, tol) => cases.push({ kind, o: Object.assign({ seed: cases.length + 1 }, o), tol });
const R = rng(99);
for (const bph of [3000, 3600, 4320, 5400, 7200, 8400, 9600, 12000, 14400, 18000]) for (const split of [.5, .505, .52, .45, .6, .33]) {
  add('clean', { bph, split }, .004);
  add('two sounds', { bph, split, extra: [Math.min(.03, .05 * 7200 / bph), .7], quiet: .6 }, .006);
  add('noisy', { bph, split, noise: .012, jitter: .001, quiet: .7, sr: 44100 }, .012);
  add('bangs + talk', { bph, split, bangs: .5, talk: .01, noise: .004 }, .012);
}
for (let i = 0; i < 12; i++) add('no clock', { bph: 7200, loud: 0, noise: .003, talk: i % 2 * .01 }, null);
for (let i = 0; i < 12; i++) add('adjusted', { bph: [3600, 7200, 12000][i % 3], split: .6, change: { at: 12, split: .5 }, secs: 26 }, .008);
for (let i = 0; i < 10; i++) add('rate given', { bph: [3600, 5400, 7200, 9600, 18000][i % 5], split: .62, noise: .01, target: [3600, 5400, 7200, 9600, 18000][i % 5] * (i < 5 ? 1 : 1.02) }, .012);
for (let i = 0; i < 10; i++) add('left marked', { bph: [3000, 3600, 5400, 7200, 9600][i % 5], split: i < 5 ? .56 : .44, left: i % 2, secs: 20 }, .004);
// the same clocks fainter and fainter; at the last step some may go unheard, but none may be misread
for (const type of ['bright', 'sharp', 'thump', 'wood']) for (const loud of [.015, .004, .002]) for (const [bph, split] of [[3600, .5], [3600, .56], [7200, .53], [9000, .47], [5000, .6]])
  add(loud > .002 ? 'muffled' : 'very faint', { type, loud, bph, split, echo: cases.length % 2, secs: 30, may: loud === .002 }, .012);
// beats that vary by several milliseconds, as real ones do
for (const type of ['bright', 'wood']) for (const loud of [.03, .008]) for (const [bph, split] of [[3600, .5], [6233, .479], [9000, .53]]) add('wandering', { type, loud, bph, split, wander: .004, secs: 28, echo: 1 }, .012);
for (let i = 0; i < 60; i++) add('no clock 2', { type: 'none', bph: 7200, loud: 0, secs: 30, talk: [0, .03, 0, .006][i % 4], bangs: i % 3 === 1 ? 1.5 : 0, hum: i % 5 === 2 ? .01 : 0, echo: i % 2 }, null);
const out = {}, bad = [];
cases.forEach((c, i) => {
  if (i % shards !== shard) return;
  const o = c.o, x = o.type ? sim2(o) : sim(o), E = new Envelope(o.sr || 48000), B = new Beat(E.rate), k = out[c.kind] = out[c.kind] || { n: 0, right: 0, wrongRate: 0, none: 0, splitErr: [], bphErr: [], lockAt: [], cpu: [] }; k.n++;
  let r = {}, lock = 0, step = 48000, seen = 0;
  for (let p = 0; p < x.length; p += step) { B.push(E.process(x.subarray(p, p + step))); const t = process.hrtime(); r = B.analyse(o.target || 0); const d = process.hrtime(t); k.cpu.push(d[0] * 1e3 + d[1] / 1e6); if (r.state === 'locked') { seen++; lock = lock || p / (o.sr || 48000); } }
  if (c.tol === null) { if (seen > 3) bad.push([c.kind, i, 'heard a clock', seen]); else k.right++; return; }
  if (r.state !== 'locked') { k.none++; if (!o.may) bad.push([c.kind, i, o.bph, o.split, r.state]); return; }
  if ('left' in o) { // the pendulum is far left halfway through A's gap (0) or B's (1), in the last full swing
    const P = 7200 / o.bph, a = x.t0 + Math.floor((o.secs - x.t0) / P - 1) * P, at = o.left ? a + P * (1 + o.split) / 2 : a + P * o.split / 2, truth = o.left ? 1 - o.split : o.split;
    B.markLeft(at * E.rate); const got = B.analyse(0).leftShare; if (!(Math.abs(got - truth) < .004)) { bad.push([c.kind, i, o.bph, 'left share', truth, got]); return; } }
  const want = o.change ? o.change.split : o.split, e = Math.min(Math.abs(r.split - want), Math.abs(1 - r.split - want)), be = Math.abs(r.bph / o.bph - 1);
  if (be > .01) { k.wrongRate++; bad.push([c.kind, i, o.bph, o.split, 'rate', r.bph.toFixed(0)]); return; }
  k.splitErr.push(e); k.bphErr.push(be * 86400); k.lockAt.push(lock); if (e <= c.tol) k.right++; else bad.push([c.kind, i, o.bph, o.split, 'split', r.split.toFixed(4)]);
});
console.log(JSON.stringify({ out, bad }));
