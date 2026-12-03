-- Neon Sprint leaderboard schema for Supabase.
--
-- Every object here is prefixed with "neonsprint_" so it can share a Supabase
-- project with other games without name clashes.
--
-- Run it once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- It is safe to re-run.

-- ---------------------------------------------------------------------------
-- Scores: one row per finished daily-track race
-- ---------------------------------------------------------------------------
create table if not exists public.neonsprint_scores (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  track_date  date not null,                 -- UTC date of the daily track
  client_id   uuid not null,                 -- random id stored in the player's browser
  player_name text not null,
  time_ms     integer not null,
  place       smallint not null,             -- finishing place in the race (1-4)
  difficulty  text not null,
  color       smallint not null default 0,

  constraint neonsprint_scores_name_len   check (char_length(btrim(player_name)) between 1 and 12),
  -- Tracks are ~15,400 units long; even with constant boosts a finish under 25s is not possible.
  constraint neonsprint_scores_time_range check (time_ms between 25000 and 600000),
  constraint neonsprint_scores_place      check (place between 1 and 4),
  constraint neonsprint_scores_difficulty check (difficulty in ('easy', 'normal', 'hard')),
  constraint neonsprint_scores_color      check (color between 0 and 5)
);

create index if not exists neonsprint_scores_board_idx
  on public.neonsprint_scores (track_date, time_ms);

-- ---------------------------------------------------------------------------
-- Row-level security: anyone may read and submit, nobody may edit or delete
-- ---------------------------------------------------------------------------
alter table public.neonsprint_scores enable row level security;

drop policy if exists neonsprint_scores_read on public.neonsprint_scores;
create policy neonsprint_scores_read
  on public.neonsprint_scores for select
  to anon, authenticated
  using (true);

drop policy if exists neonsprint_scores_insert on public.neonsprint_scores;
create policy neonsprint_scores_insert
  on public.neonsprint_scores for insert
  to anon, authenticated
  -- only today's track (with a day of slack either side for time zones / midnight)
  with check (
    track_date between (now() at time zone 'utc')::date - 1
                   and (now() at time zone 'utc')::date + 1
  );

revoke all on public.neonsprint_scores from anon, authenticated;
grant select, insert on public.neonsprint_scores to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Board view: each player's best time per daily track
-- ---------------------------------------------------------------------------
create or replace view public.neonsprint_daily_best
  with (security_invoker = true) as
select distinct on (track_date, client_id)
  track_date, client_id, player_name, time_ms, place, difficulty, color, created_at
from public.neonsprint_scores
order by track_date, client_id, time_ms asc, created_at asc;

revoke all on public.neonsprint_daily_best from anon, authenticated;
grant select on public.neonsprint_daily_best to anon, authenticated;
