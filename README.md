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
| Wingman orders (form up, attack, cover) | WINGMAN | F |
| Refuelling probe | PROBE | V |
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

## What's in the missions

- Menus: a live title scene of your flight above the clouds, mission charts drawn from the real terrain, a pictured store and loadout, and a squadron patch for every mission you clear.
- **Skies:** each mission has its own cloud types and cover (cumulus to thunderheads, cirrus, mackerel sky, overcast,
  or none), with the sun by day and the moon and stars by night. Recipes are in `src/skies.js`.
- **Weapons and damage:** AIM-9X and AIM-120 shaped missiles with motor flame and smoke trails; hit jets show holes,
  smoke and fire; kills break up, shed a wing, fall burning and leave a crash fire or a splash.
- **Cockpit view:** a Super Hornet style dash with a moving-map situation page, stores page, attitude display, caution
  lights and an approach (AOA) indexer; a HUD with heading tape and pitch ladder; an F/A-18 style stick grip in 3D, throttles and switches.
  Wide screens add engine/fuel and standby instruments; upright phones keep a simple dash.
- **Thirteen rounds**, launching from runways or a carrier. Carrier landings need gear and hook down; follow the meatball.
- **Strike missions:** select bombs (Q) and release when the pipper is on the target. Missiles can't lock ground targets.
  SAM sites lose you when a hill is in the way.
- **Battle damage:** engine, fuel, gear, controls and radar can fail. Eject if the jet is lost.
- **DUKE**, your wingman, joins most rounds from round 4. A switch on the briefing takes him or leaves him on any mission with enemies.
- **Hangar:** six jets (F/A-18E, F-16C, A-10C, F-14D, F-35C, F-22A) with their own speed, braking, turning, toughness,
  load, radar signature and model. Only the F/A-18E, F-14D and F-35C fly carrier missions. Bought with coins; free to try
  in practice missions. Figures are in `src/planes.js`.
- **Refuelling:** put the probe out, match the tanker's speed and fly into the basket.
- **JACKAL**, a rival ace, runs when hurt and returns better equipped.
- **Daily challenge:** one setup per date with a standard jet, and a score you can copy and send.
- **Practice:** carrier quals, strike range, night traps, tanker practice.

## Coins, store and loadout

Win a round to earn coins for speed (flight time under target), fuel, ammo and hull. Replays pay half.
The Store unlocks guns, missiles, defenses and upgrades. Each sortie you fit them within a weight limit;
a heavier jet accelerates and turns up to 12% worse. Items and prices are in `src/arsenal.js`.

## Ideas for next versions

- Paint schemes
- Tilt-to-fly option
- Anti-ship missions
- More realistic drag and energy physics
- Android APK wrapper (Capacitor) for side-loading
