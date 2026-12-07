# SmartNav OS

Educational live navigation & telemetry simulator: GNSS/IMU fusion, map matching, A* routing with live traffic, EV energy + charger detours, V2X hazards, and calm turn-by-turn HMI.

## Run locally

```bash
cd /agent/repos/smartnav-os
python3 -m http.server 5174 --bind 127.0.0.1
```

Open [http://127.0.0.1:5174](http://127.0.0.1:5174).

Or with any static file server from this folder.

## What improved vs the draft

- Repaired broken template literals / truncated graph data by rebuilding the sim cleanly
- Reliable A* routing with EV SoC checks and charger detours
- Live drive animation with raw GPS vs Kalman vs map-matched pose and tunnel uncertainty growth
- V2X construction toggle, traffic edge weights, SPaT/GLOSA HUD stretch
- Hero-first cartographic UI, then the three-panel workspace
- Educational six-pillar section + privacy footnotes (not security theater)

## Stack

Vanilla HTML/CSS/JS modules. Zero npm dependencies.
