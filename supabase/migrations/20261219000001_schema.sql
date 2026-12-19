-- =============================================================
-- من المختلف؟ / Who's Different?  —  tables, RLS and realtime
-- Run this first (Supabase SQL editor or `supabase db push`).
-- =============================================================

-- private schema: NOT exposed through the API, so clients can never
-- read the questions, the round secrets or who is different.
create schema if not exists game_private;
revoke all on schema game_private from public;
alter default privileges in schema game_private revoke execute on functions from public;

-- -------------------------------------------------------------
-- public tables (readable through RLS)
-- -------------------------------------------------------------
create table if not exists public.profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  display_name    text not null default '',
  avatar          text not null default '',
  games_played    int  not null default 0,
  wins            int  not null default 0,
  rounds_played   int  not null default 0,
  correct_votes   int  not null default 0,
  times_different int  not null default 0,
  times_escaped   int  not null default 0,
  total_points    int  not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.rooms (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  owner_id         uuid not null references auth.users(id) on delete cascade,
  phase            text not null default 'lobby'
                   check (phase in ('lobby','question','answer','discussion','voting','reveal','results','final')),
  round_no         int  not null default 0,
  phase_started_at timestamptz,
  phase_ends_at    timestamptz,
  settings         jsonb not null default '{}'::jsonb,
  game_id          uuid,
  current_round_id uuid,
  used_pairs       int[] not null default '{}',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table if not exists public.room_players (
  room_id     uuid not null references public.rooms(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null,
  avatar      text not null,
  score       int  not null default 0,
  joined_at   timestamptz not null default now(),
  kicked      boolean not null default false,
  has_left    boolean not null default false,
  in_round    boolean not null default false,  -- takes part in the current round
  played_game boolean not null default false,  -- took part in the current game
  answered    boolean not null default false,  -- progress flags only, never the content
  voted       boolean not null default false,
  guessed     boolean not null default false,
  primary key (room_id, user_id)
);
create index if not exists room_players_user_idx on public.room_players(user_id);

create table if not exists public.chat_messages (
  id         bigint generated always as identity primary key,
  room_id    uuid not null references public.rooms(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  name       text not null,
  avatar     text not null,
  body       text not null check (char_length(body) between 1 and 200),
  created_at timestamptz not null default now()
);
create index if not exists chat_room_idx on public.chat_messages(room_id, created_at desc);

create table if not exists public.games (
  id            uuid primary key default gen_random_uuid(),
  room_id       uuid references public.rooms(id) on delete set null,
  code          text not null,
  mode          text not null,
  started_at    timestamptz not null default now(),
  ended_at      timestamptz,
  rounds_played int not null default 0,
  scoreboard    jsonb not null default '[]'::jsonb
);

create table if not exists public.game_players (
  game_id uuid not null references public.games(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name    text not null,
  avatar  text not null,
  score   int  not null,
  rank    int  not null,
  won     boolean not null,
  primary key (game_id, user_id)
);

-- -------------------------------------------------------------
-- private tables (no API access at all)
-- -------------------------------------------------------------
create table if not exists game_private.question_pairs (
  id           int primary key,
  category     text not null check (category in ('food','movies','games','daily','travel','animals','tech','funny')),
  expert       boolean not null default false,
  normal_ar    text not null,
  different_ar text not null,
  normal_en    text not null,
  different_en text not null
);

create table if not exists game_private.rounds (
  id            uuid primary key default gen_random_uuid(),
  room_id       uuid not null references public.rooms(id) on delete cascade,
  round_no      int  not null,
  pair_id       int  not null,
  mode          text not null,
  num_different int  not null,
  salt          text not null default md5(gen_random_uuid()::text),
  normal_ar     text not null,
  normal_en     text not null,
  diff_ar       text not null,
  diff_en       text not null,
  guess_options jsonb not null,  -- [{ar,en} x4]
  guess_correct int  not null,
  scored        boolean not null default false,
  created_at    timestamptz not null default now()
);

create table if not exists game_private.round_players (
  round_id       uuid not null references game_private.rounds(id) on delete cascade,
  room_id        uuid not null,
  user_id        uuid not null,
  is_different   boolean not null,
  answer         text,
  answered_at    timestamptz,
  vote_targets   uuid[],
  voted_at       timestamptz,
  guess          int,
  votes_received int not null default 0,
  caught         boolean not null default false,
  points         int not null default 0,
  primary key (round_id, user_id)
);

create table if not exists game_private.room_presence (
  room_id   uuid not null references public.rooms(id) on delete cascade,
  user_id   uuid not null,
  last_seen timestamptz not null default now(),
  primary key (room_id, user_id)
);

-- -------------------------------------------------------------
-- RLS
-- -------------------------------------------------------------
alter table public.profiles      enable row level security;
alter table public.rooms         enable row level security;
alter table public.room_players  enable row level security;
alter table public.chat_messages enable row level security;
alter table public.games         enable row level security;
alter table public.game_players  enable row level security;
alter table game_private.question_pairs enable row level security;
alter table game_private.rounds         enable row level security;
alter table game_private.round_players  enable row level security;
alter table game_private.room_presence  enable row level security;

-- helper used by the policies (security definer so it can read room_players)
create or replace function game_private.is_member(p_room uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.room_players
    where room_id = p_room and user_id = auth.uid() and not kicked
  );
$$;
grant usage on schema game_private to authenticated;
grant execute on function game_private.is_member(uuid) to authenticated;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for select to authenticated using (id = auth.uid());

drop policy if exists "members read room" on public.rooms;
create policy "members read room" on public.rooms for select to authenticated using (game_private.is_member(id));

drop policy if exists "members read players" on public.room_players;
create policy "members read players" on public.room_players for select to authenticated using (game_private.is_member(room_id));

drop policy if exists "members read chat" on public.chat_messages;
create policy "members read chat" on public.chat_messages for select to authenticated using (game_private.is_member(room_id));

drop policy if exists "own game rows" on public.game_players;
create policy "own game rows" on public.game_players for select to authenticated using (user_id = auth.uid());

drop policy if exists "games I played" on public.games;
create policy "games I played" on public.games for select to authenticated
  using (exists (select 1 from public.game_players gp where gp.game_id = games.id and gp.user_id = auth.uid()));

-- No insert/update/delete policies anywhere: every write goes through the
-- security-definer functions in the next migration, which validate it.
revoke insert, update, delete on all tables in schema public from anon, authenticated;
revoke all on all tables in schema game_private from anon, authenticated;

-- -------------------------------------------------------------
-- Realtime: clients listen to these tables (RLS still applies)
-- -------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.rooms;         exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.room_players;  exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.chat_messages; exception when duplicate_object then null; end;
  end if;
end $$;
