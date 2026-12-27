#!/bin/bash
# Simulated clocks with known errors, checked side by side.
cd "$(dirname "$0")/.." || exit 1
D=$(mktemp -d); for i in 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do node test/engine.test.js $i 16 > "$D/$i" 2>&1 & done; wait
python3 test/report.py "$D"/*
