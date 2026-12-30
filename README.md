# Sky Strike

A modern jet fighter game: take off, dogfight, and land again. Runs in any modern browser, on a phone (touch) or computer (keyboard).

## Play

Open `docs/index.html`. It is a single self-contained file that works offline.

To play from a phone link, turn on GitHub Pages: Settings → Pages → Deploy from a branch → `main` / `docs`.

## Controls

| Action | Touch | Keyboard |
|---|---|---|
| Fly | Left stick (pull down to climb) | Arrow keys |
| Throttle / afterburner | Right slider / top of slider | W / S |
| Fire | FIRE | Space |
| Weapon / target | WPN / TGT | Q / T |
| Flares | FLARE | X |
| Jettison drop tanks | TANKS | R |
| Tailhook (carrier) | HOOK | H |
| Eject (press twice) | EJECT (shows when hurt) | E |
| View (cockpit, chase, side) | VIEW | C |
| Gear / brake | GEAR / BRAKE | G / B |
| Auto-land (rounds 1–3) | AUTO LAND | L |
| Pause | II | P |

## Develop

```sh
npm install
npm test          # headless flight and mission checks
npm run balance   # bot plays every round; rough difficulty curve
npm run build     # writes docs/index.html
```

Round ladder, weapons, enemies and weather are all tuned in `src/config.js`.

## Coins, store and loadout

Win a round to earn coins for speed (flight time under target), fuel, ammo and hull. Replays pay half.
The Store unlocks guns, missiles, defenses and upgrades. Each sortie you fit them within a weight limit;
a heavier jet accelerates and turns up to 12% worse. Items and prices are in `src/arsenal.js`.

## Ideas for next versions

- More jets to buy and paint schemes
- Tilt-to-fly option
- Carrier takeoff and landing rounds
- Mid-air refueling
- Ground targets: SAM sites, ships, bombing runs
- Wingman
- Android APK wrapper (Capacitor) for side-loading
