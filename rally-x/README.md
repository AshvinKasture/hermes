# Neon Run — Rally-X-inspired browser game

A self-contained browser arcade game with original vector-style graphics and original maze layouts. It needs no API, account, external image/audio files, or build-time package installation.

## Run locally

From this directory:

```bash
python3 -m http.server 8088
```

Open `http://localhost:8088/`. Use arrow keys or WASD to choose a direction; the car keeps moving that way until you choose another direction or reach a wall. Space deploys smoke. Click Start to begin.

## Rules in this MVP

- Ten flags per round; values rise by 100 points.
- The special flag doubles its value and the values of flags collected after it until a crash.
- Fuel drains during play; each smoke screen costs 3 fuel; low/no fuel slows the car.
- A crash costs one car, resets flag progression and the round's flags, but keeps total score.
- Remaining fuel awards 100 points per unit when a round is cleared.
- Challenge rounds occur on rounds 3, 7, 11, 15, etc.; pursuers wait until fuel runs out.

The game takes inspiration from the original Rally-X rules, but uses new name treatment, maze layouts, graphics, and sound effects.

## Tests

```bash
node --test test/game.test.js
```

## Hosting

Docker Compose serves the static site on `127.0.0.1:9130`. Caddy strips `/rally-x` and proxies to that local port. Deployment is handled by `../ops-scripts/deploy-rally-x.sh` after review.
