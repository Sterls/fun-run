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
- Real-time multiplayer in private rooms for up to 4 players (optional, via Supabase)
- A daily challenge track with an online leaderboard (optional, via Supabase)
- Your name, color, difficulty and win record are saved locally

## Race friends (real-time multiplayer)

Open **👥 Race friends** to create a private room, then share the 5-letter code or the invite link (`…?room=CODE`). Up to 4 people can race together, and empty spots are filled with computer racers. The first person in the room is the host and starts each race; if the host leaves, the next player takes over.

How it works:

- Rooms use [Supabase Realtime](https://supabase.com/docs/guides/realtime) channels named `neonsprint:room:<CODE>`, with *broadcast* for game messages and *presence* for who's in the room. **No database tables are needed.**
- Each player's device runs their own racer and sends its position 8 times a second; other players are drawn from those updates, smoothed out. The host also runs the computer racers.
- Zaps and mines are sent as events, and each device applies hits to its own racer.
- Online races can't be paused, because the race keeps going for everyone else.

Notes:

- It uses the same `config.js` as the leaderboard. Realtime channels must allow public access, which is the default. If you've turned on *"Allow public access" → off* / private-only channels under **Realtime → Settings**, rooms won't connect.
- Each device reports its own position, so a modified client could cheat. That's fine for playing with friends, but not for competitive play.
- Each racer's updates count toward your Supabase Realtime message quota. A 4-player race is roughly 3,000–4,000 messages, so keep an eye on the usage page. `NET_HZ` in `game.js` controls the update rate.
- The Supabase client library is bundled in `vendor/` (supabase-js 2.120.0, MIT license) and only loads when someone opens multiplayer.

For local development without Supabase, add `?net=local` to the URL: rooms then work between tabs of the same browser.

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
- `net.js`: multiplayer room connection (Supabase Realtime, or same-browser tabs with `?net=local`)
- `config.js`: Supabase URL and public key (leaderboard and multiplayer)
- `vendor/`: bundled supabase-js browser build and its license
- `supabase/neonsprint_leaderboard.sql`: database schema
