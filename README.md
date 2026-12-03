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
- A daily challenge track with an online leaderboard (optional, via Supabase)
- Your name, color, difficulty and win record are saved locally

## Daily challenge and leaderboard

The **Daily challenge** track is the same for everyone each day (it changes at 00:00 UTC), so times can be compared on an online leaderboard. **Random** tracks are just for fun and don't post scores.

The leaderboard uses [Supabase](https://supabase.com) through its REST API (no SDK or build step). Without it, the game still works: the leaderboard button simply doesn't appear.

All database objects are prefixed `neonsprint_`, so they can live in a Supabase project shared with other games:

- `neonsprint_scores`: one row per finished daily race
- `neonsprint_daily_best`: a view with each player's best time per day

### Setup

1. In the Supabase dashboard, open **SQL Editor**, paste in [`supabase/neonsprint_leaderboard.sql`](supabase/neonsprint_leaderboard.sql), and run it. It is safe to run again.
2. Copy your **Project URL** and **anon** / **publishable** key (Project Settings → API) into [`config.js`](config.js).
3. Deploy the site.

The anon/publishable key is meant to be public: row-level security only lets visitors read scores and insert new ones for today's track, never edit or delete them. **Never** put the `service_role` / secret key in `config.js`.

Players don't have accounts: each browser gets a random ID, and the board shows each ID's best time. Scores are submitted by the browser, so a determined person could post a fake time. The database rejects impossible times (under 25 seconds) and scores for past days. Deleting a bad row from the Supabase table editor removes it from the board.

## Hosting

The site is static files, so any static host works:

- **GitHub Pages**: Settings → Pages → *Deploy from a branch*, choose the branch and `/ (root)`.
- **Cloudflare Pages**: connect the repo, leave the build command empty, and set the output directory to `/`.

## Files

- `index.html`: page structure and UI overlays
- `style.css`: UI styling
- `game.js`: game engine (track generation, physics, AI, rendering, input, audio, leaderboard client)
- `config.js`: Supabase URL and public key for the leaderboard
- `supabase/neonsprint_leaderboard.sql`: database schema
