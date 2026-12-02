# Neon Sprint

A modern, browser-based side-scrolling party racer. Race three AI rivals across a procedurally generated neon track, jump and double-jump over gaps and spikes, grab power-ups, and use them on each other.

No build step and no dependencies: open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```

Then visit http://localhost:8000.

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Jump / double-jump (hold for higher) | `Space`, `↑`, `W` | Jump button or tap the screen |
| Use power-up | `E`, `Shift`, `X` | Item button |
| Pause | `Esc`, `P` | ❚❚ button |
| Mute | `M` | 🔊 button |

## Power-ups

Grab the glowing `?` boxes. Racers further back get better items.

- 🚀 **Boost**: a burst of speed
- 🛡️ **Shield**: blocks the next hit
- 💣 **Mine**: drops behind you and stuns whoever runs into it
- ⚡ **Zap**: stuns every racer ahead of you

## Features

- A new procedurally generated track every race: gaps, steps, spike strips and floating-platform pits
- AI rivals at three difficulty levels (Chill, Normal, Ruthless), with light rubber-banding to keep races close
- Coyote time, jump buffering and variable jump height so the controls feel responsive
- Synthwave parallax background, particles, squash-and-stretch animation and screen shake
- Synthesized sound effects (Web Audio, no asset files)
- Responsive layout with touch controls for phones in portrait and landscape
- Your name, color, difficulty and win record are saved locally

## Files

- `index.html`: page structure and UI overlays
- `style.css`: UI styling
- `game.js`: game engine (track generation, physics, AI, rendering, input, audio)
