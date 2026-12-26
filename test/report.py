import sys, json
T, bad = {}, []
for f in sys.argv[1:]:
    s = open(f).read()
    try: j = json.loads(s)
    except ValueError: print(s[:600]); sys.exit(1)
    bad += j['bad']
    for k, v in j['out'].items():
        t = T.setdefault(k, {a: ([] if isinstance(b, list) else 0) for a, b in v.items()})
        for a in v: t[a] += v[a]
q = lambda a, p: sorted(a)[min(len(a) - 1, int(len(a) * p))] if a else float('nan')
for k, t in T.items():
    print(f"{k:13} right {t['right']}/{t['n']}  no reading {t['none']}  wrong rate {t['wrongRate']} | split error points: median {q(t['splitErr'],.5)*100:.2f} worst {q(t['splitErr'],1)*100:.2f} | rate error s/day median {q(t['bphErr'],.5):.1f} worst {q(t['bphErr'],1):.1f} | first reading s median {q(t['lockAt'],.5):.1f} worst {q(t['lockAt'],1):.1f} | ms per look median {q(t['cpu'],.5):.1f} worst {q(t['cpu'],1):.0f}")
for b in bad[:25]: print('  ', b)
print('all passed' if not bad else f'{len(bad)} FAILED'); sys.exit(bool(bad))
