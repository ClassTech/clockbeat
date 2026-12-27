# Clock beat

Listens to a mechanical clock through a phone's microphone and shows whether it is in beat, how far out it is, and its rate. Runs in the browser, installs to the Home Screen and works offline. Sound is measured on the phone and never recorded or sent.

- `engine.js`: turns sound into beat, split and rate
- `worklet.js`: feeds microphone sound to the engine on the audio thread
- `index.html`: the display
- `sw.js`, `manifest.json`, `icons/`: offline use; bump `VERSION` in both `sw.js` and `index.html` with every change
- `test/run.sh`: simulated clocks with known errors, about 25 seconds

"In beat" means tick and tock split the full swing no worse than 51 / 49; "slightly out" is up to 53 / 47.

The page turns itself to match how the phone is held, upside down included, using the tilt sensor (asked for when Listen is pressed). Without the sensor, a button in the corner turns it by hand.
