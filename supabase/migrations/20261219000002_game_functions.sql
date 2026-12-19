-- =============================================================
-- من المختلف؟ / Who's Different?  —  game logic (server side)
-- Every game action is one of the public.* functions below.
-- They run as security definer, check who is calling and what
-- phase the room is in, and are the only way to change data.
-- =============================================================

-- ---------- small helpers (private) ----------

create or replace function game_private.uid()
returns uuid language plpgsql stable as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'NOT_AUTHENTICATED'; end if;
  return u;
end $$;

create or replace function game_private.clamp_int(v text, def int, lo int, hi int)
returns int language sql immutable as $$
  select case when v ~ '^\d{1,5}$' then least(greatest(v::int, lo), hi) else def end;
$$;

create or replace function game_private.all_categories()
returns text[] language sql immutable as $$
  select array['food','movies','games','daily','travel','animals','tech','funny'];
$$;

-- turns whatever the client sent into valid settings
create or replace function game_private.clean_settings(p jsonb)
returns jsonb language plpgsql immutable as $$
declare
  s    jsonb := coalesce(p, '{}'::jsonb);
  mode text  := coalesce(s->>'mode', 'classic');
  cats text[];
begin
  if jsonb_typeof(s) <> 'object' then s := '{}'::jsonb; mode := 'classic'; end if;
  if mode not in ('classic','double','expert') then mode := 'classic'; end if;
  if jsonb_typeof(s->'categories') = 'array' then
    select coalesce(array_agg(distinct c), '{}') into cats
    from jsonb_array_elements_text(s->'categories') c
    where c = any(game_private.all_categories());
  end if;
  if cats is null or cardinality(cats) = 0 then cats := game_private.all_categories(); end if;
  return jsonb_build_object(
    'mode',              mode,
    'rounds',            game_private.clamp_int(s->>'rounds', 5, 1, 20),
    'answer_time',       game_private.clamp_int(s->>'answer_time', 45, 15, 180),
    'discussion_time',   game_private.clamp_int(s->>'discussion_time', 90, 20, 300),
    'vote_time',         game_private.clamp_int(s->>'vote_time', 30, 15, 120),
    'max_players',       game_private.clamp_int(s->>'max_players', 15, 3, 15),
    'anonymous_answers', case when s->>'anonymous_answers' = 'false' then false else true end,
    'categories',        to_jsonb(cats)
  );
end $$;

create or replace function game_private.min_players(p_mode text)
returns int language sql immutable as $$
  select case when p_mode = 'double' then 5 else 3 end;
$$;

create or replace function game_private.clean_name(p text)
returns text language plpgsql immutable as $$
declare n text := btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g'));
begin
  if char_length(n) < 1 or char_length(n) > 20 then raise exception 'INVALID_NAME'; end if;
  return n;
end $$;

create or replace function game_private.clean_avatar(p text)
returns text language plpgsql immutable as $$
begin
  if p is null or char_length(p) < 3 or char_length(p) > 24 or position('|' in p) = 0 then
    raise exception 'INVALID_AVATAR';
  end if;
  return p;
end $$;

create or replace function game_private.new_code()
returns text language plpgsql volatile as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  c text;
begin
  loop
    c := '';
    for i in 1..6 loop
      c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.rooms where code = c);
  end loop;
  return c;
end $$;

create or replace function game_private.upsert_profile(p_user uuid, p_name text, p_avatar text)
returns void language sql volatile as $$
  insert into public.profiles(id, display_name, avatar) values (p_user, p_name, p_avatar)
  on conflict (id) do update set display_name = excluded.display_name, avatar = excluded.avatar, updated_at = now();
$$;

-- member row of the caller (raises when not in the room or kicked)
create or replace function game_private.assert_member(p_room uuid, p_user uuid)
returns public.room_players language plpgsql stable as $$
declare p public.room_players;
begin
  select * into p from public.room_players where room_id = p_room and user_id = p_user;
  if not found then raise exception 'NOT_IN_ROOM'; end if;
  if p.kicked then raise exception 'KICKED'; end if;
  return p;
end $$;

create or replace function game_private.assert_owner(p_room uuid, p_user uuid)
returns public.rooms language plpgsql volatile as $$
declare r public.rooms;
begin
  select * into r from public.rooms where id = p_room for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  if r.owner_id <> p_user then raise exception 'NOT_OWNER'; end if;
  return r;
end $$;

create or replace function game_private.active_count(p_room uuid)
returns int language sql stable as $$
  select count(*)::int from public.room_players where room_id = p_room and not kicked and not has_left;
$$;

create or replace function game_private.set_phase(p_room uuid, p_phase text, p_seconds int)
returns void language sql volatile as $$
  update public.rooms
     set phase = p_phase,
         phase_started_at = now(),
         phase_ends_at = case when p_seconds is null then null else now() + make_interval(secs => p_seconds) end,
         updated_at = now()
   where id = p_room;
$$;

-- ---------- rounds ----------

create or replace function game_private.pick_pair(p_room uuid, p_cats text[], p_expert boolean)
returns game_private.question_pairs language plpgsql volatile as $$
declare
  q    game_private.question_pairs;
  used int[];
begin
  select used_pairs into used from public.rooms where id = p_room;
  select * into q from game_private.question_pairs
   where category = any(p_cats) and expert = p_expert and not (id = any(used))
   order by random() limit 1;
  if not found then
    -- everything in these categories was played: start the pool again
    update public.rooms set used_pairs = '{}' where id = p_room;
    select * into q from game_private.question_pairs
     where category = any(p_cats) and expert = p_expert order by random() limit 1;
  end if;
  if not found then
    select * into q from game_private.question_pairs where expert = p_expert order by random() limit 1;
  end if;
  if not found then
    select * into q from game_private.question_pairs order by random() limit 1;
  end if;
  if not found then raise exception 'NO_QUESTIONS'; end if;
  update public.rooms set used_pairs = array_append(used_pairs, q.id) where id = p_room;
  return q;
end $$;

create or replace function game_private.end_game(p_room uuid)
returns void language plpgsql volatile as $$
declare r public.rooms;
begin
  select * into r from public.rooms where id = p_room for update;
  if r.game_id is not null and exists (select 1 from public.games where id = r.game_id and ended_at is null) then
    with ranked as (
      select p.user_id, p.name, p.avatar, p.score,
             rank() over (order by p.score desc)::int as rnk,
             (p.score = max(p.score) over () and p.score > 0) as won
        from public.room_players p
       where p.room_id = p_room and p.played_game and not p.kicked
    ), ins as (
      insert into public.game_players(game_id, user_id, name, avatar, score, rank, won)
      select r.game_id, user_id, name, avatar, score, rnk, won from ranked
      on conflict do nothing
      returning user_id, won
    )
    update public.profiles pr
       set games_played = games_played + 1,
           wins = wins + case when ins.won then 1 else 0 end,
           updated_at = now()
      from ins where pr.id = ins.user_id;

    update public.games g
       set ended_at = now(),
           rounds_played = r.round_no,
           scoreboard = coalesce((
             select jsonb_agg(jsonb_build_object('user_id', user_id, 'name', name, 'avatar', avatar,
                                                 'score', score, 'rank', rank, 'won', won)
                              order by rank, name)
               from public.game_players where game_id = r.game_id), '[]'::jsonb)
     where g.id = r.game_id;
  end if;
  update public.room_players set in_round = false where room_id = p_room;
  perform game_private.set_phase(p_room, 'final', null);
end $$;

create or replace function game_private.start_round(p_room uuid)
returns void language plpgsql volatile as $$
declare
  r       public.rooms;
  s       jsonb;
  v_mode  text;
  v_k     int;
  cats    text[];
  q       game_private.question_pairs;
  v_swap  boolean;
  n_ar text; n_en text; d_ar text; d_en text;
  v_opts  jsonb;
  v_ok    int;
  v_round uuid;
begin
  select * into r from public.rooms where id = p_room for update;
  s := r.settings;
  v_mode := s->>'mode';
  if game_private.active_count(p_room) < game_private.min_players(v_mode) then
    perform game_private.end_game(p_room);
    return;
  end if;
  v_k := case when v_mode = 'double' then 2 else 1 end;
  select array_agg(c) into cats from jsonb_array_elements_text(s->'categories') c;

  q := game_private.pick_pair(p_room, cats, v_mode = 'expert');

  -- randomly decide which side of the pair the majority gets
  v_swap := random() < 0.5;
  if v_swap then
    n_ar := q.different_ar; n_en := q.different_en; d_ar := q.normal_ar; d_en := q.normal_en;
  else
    n_ar := q.normal_ar; n_en := q.normal_en; d_ar := q.different_ar; d_en := q.different_en;
  end if;

  -- 4 options for the different player's bonus guess: the real normal question + 3 decoys
  with opts as (
    select jsonb_build_object('ar', n_ar, 'en', n_en) as txt, true as ok
    union all
    select case when random() < 0.5
                then jsonb_build_object('ar', d.normal_ar, 'en', d.normal_en)
                else jsonb_build_object('ar', d.different_ar, 'en', d.different_en) end, false
      from (select * from game_private.question_pairs
             where id <> q.id
             order by (category = q.category) desc, random() limit 3) d
  ), shuffled as (
    select txt, ok, (row_number() over (order by random()) - 1)::int as idx from opts
  )
  select jsonb_agg(txt order by idx), max(idx) filter (where ok) into v_opts, v_ok from shuffled;

  insert into game_private.rounds(room_id, round_no, pair_id, mode, num_different,
                                  normal_ar, normal_en, diff_ar, diff_en, guess_options, guess_correct)
  values (p_room, r.round_no + 1, q.id, v_mode, v_k, n_ar, n_en, d_ar, d_en, v_opts, v_ok)
  returning id into v_round;

  insert into game_private.round_players(round_id, room_id, user_id, is_different)
  select v_round, p_room, user_id, rn <= v_k
    from (select user_id, row_number() over (order by random()) as rn
            from public.room_players
           where room_id = p_room and not kicked and not has_left) x;

  update public.room_players
     set in_round = (not kicked and not has_left),
         played_game = played_game or (not kicked and not has_left),
         answered = false, voted = false, guessed = false
   where room_id = p_room;

  update public.rooms set round_no = r.round_no + 1, current_round_id = v_round where id = p_room;
  perform game_private.set_phase(p_room, 'question', 7);
end $$;

-- votes per player and who counts as "caught"
-- caught = a different player with at least one vote whose vote count
-- reaches the k-th highest count (k = number of different players).
create or replace function game_private.tally(p_round uuid)
returns table(user_id uuid, votes int, caught boolean) language sql stable as $$
  with rd as (select num_different as k from game_private.rounds where id = p_round),
  t as (
    select rp.user_id, rp.is_different,
           (select count(*) from game_private.round_players v
             where v.round_id = p_round and rp.user_id = any(coalesce(v.vote_targets, '{}')))::int as votes
      from game_private.round_players rp where rp.round_id = p_round
  ),
  th as (select votes from t order by votes desc offset (select k - 1 from rd) limit 1)
  select t.user_id, t.votes,
         (t.is_different and t.votes > 0 and t.votes >= coalesce((select votes from th), 0)) as caught
    from t;
$$;

create or replace function game_private.score_round(p_room uuid)
returns void language plpgsql volatile as $$
declare rd game_private.rounds;
begin
  select g.* into rd from game_private.rounds g
    join public.rooms r on r.current_round_id = g.id
   where r.id = p_room for update of g;
  if not found or rd.scored then return; end if;

  update game_private.round_players rp
     set votes_received = t.votes, caught = t.caught
    from game_private.tally(rd.id) t
   where rp.round_id = rd.id and rp.user_id = t.user_id;

  -- normal player: +2 for each different player they voted for
  -- different player: +3 if not caught, +1 if they guessed the normal question
  update game_private.round_players rp
     set points = case
       when rp.is_different then
            (case when not rp.caught then 3 else 0 end)
          + (case when rp.guess is not null and rp.guess = rd.guess_correct then 1 else 0 end)
       else 2 * (select count(*) from game_private.round_players d
                  where d.round_id = rd.id and d.is_different
                    and d.user_id = any(coalesce(rp.vote_targets, '{}')))::int
     end
   where rp.round_id = rd.id;

  update public.room_players p
     set score = p.score + rp.points
    from game_private.round_players rp
   where rp.round_id = rd.id and p.room_id = p_room and p.user_id = rp.user_id;

  update public.profiles pr
     set rounds_played   = rounds_played + 1,
         total_points    = total_points + rp.points,
         correct_votes   = correct_votes + case when rp.is_different then 0 else rp.points / 2 end,
         times_different = times_different + case when rp.is_different then 1 else 0 end,
         times_escaped   = times_escaped + case when rp.is_different and not rp.caught then 1 else 0 end,
         updated_at      = now()
    from game_private.round_players rp
   where rp.round_id = rd.id and pr.id = rp.user_id;

  update game_private.rounds set scored = true where id = rd.id;
end $$;

-- has everyone who still plays done what this phase needs?
create or replace function game_private.phase_complete(p_room uuid)
returns boolean language plpgsql stable as $$
declare r public.rooms;
begin
  select * into r from public.rooms where id = p_room;
  if r.phase = 'answer' then
    return not exists (select 1 from public.room_players
                        where room_id = p_room and in_round and not kicked and not has_left and not answered);
  elsif r.phase = 'voting' then
    return not exists (select 1 from public.room_players
                        where room_id = p_room and in_round and not kicked and not has_left and not voted);
  elsif r.phase = 'reveal' then
    return now() >= r.phase_started_at + interval '8 seconds'
       and not exists (select 1 from game_private.round_players rp
                         join public.room_players p on p.room_id = rp.room_id and p.user_id = rp.user_id
                        where rp.round_id = r.current_round_id and rp.is_different and rp.guess is null
                          and not p.kicked and not p.has_left);
  end if;
  return false;
end $$;

create or replace function game_private.go_next(p_room uuid)
returns void language plpgsql volatile as $$
declare r public.rooms; s jsonb;
begin
  select * into r from public.rooms where id = p_room for update;
  s := r.settings;
  case r.phase
    when 'question'   then perform game_private.set_phase(p_room, 'answer',     (s->>'answer_time')::int);
    when 'answer'     then perform game_private.set_phase(p_room, 'discussion', (s->>'discussion_time')::int);
    when 'discussion' then perform game_private.set_phase(p_room, 'voting',     (s->>'vote_time')::int);
    when 'voting'     then perform game_private.set_phase(p_room, 'reveal',     25);
    when 'reveal'     then
      perform game_private.score_round(p_room);
      perform game_private.set_phase(p_room, 'results', 15);
    when 'results'    then
      if r.round_no >= (s->>'rounds')::int then
        perform game_private.end_game(p_room);
      else
        perform game_private.start_round(p_room);
      end if;
    else null;
  end case;
end $$;

-- after someone leaves or is kicked during a game
create or replace function game_private.after_player_removed(p_room uuid)
returns void language plpgsql volatile as $$
declare r public.rooms;
begin
  select * into r from public.rooms where id = p_room for update;
  -- hand the room to someone else if the owner is gone
  if not exists (select 1 from public.room_players
                  where room_id = p_room and user_id = r.owner_id and not kicked and not has_left) then
    update public.rooms set owner_id = coalesce((
      select user_id from public.room_players
       where room_id = p_room and not kicked and not has_left order by joined_at limit 1), owner_id)
     where id = p_room;
  end if;
  if r.phase in ('lobby', 'final') then return; end if;
  if game_private.active_count(p_room) < game_private.min_players(r.settings->>'mode') then
    perform game_private.end_game(p_room);
  elsif game_private.phase_complete(p_room) then
    perform game_private.go_next(p_room);
  end if;
end $$;

-- =============================================================
-- PUBLIC API (called with supabase.rpc)
-- =============================================================

create or replace function public.update_profile(p_name text, p_avatar text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare me uuid := game_private.uid(); n text := game_private.clean_name(p_name); a text := game_private.clean_avatar(p_avatar);
begin
  perform game_private.upsert_profile(me, n, a);
  update public.room_players set name = n, avatar = a where user_id = me and not kicked;
end $$;

create or replace function public.create_room(p_name text, p_avatar text, p_settings jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := game_private.uid();
  n  text := game_private.clean_name(p_name);
  a  text := game_private.clean_avatar(p_avatar);
  r  public.rooms;
begin
  perform game_private.upsert_profile(me, n, a);
  -- light abuse guard: at most 5 rooms per user per 10 minutes
  if (select count(*) from public.rooms where owner_id = me and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'RATE_LIMIT';
  end if;
  insert into public.rooms(code, owner_id, settings)
  values (game_private.new_code(), me, game_private.clean_settings(p_settings))
  returning * into r;
  insert into public.room_players(room_id, user_id, name, avatar) values (r.id, me, n, a);
  insert into game_private.room_presence(room_id, user_id) values (r.id, me);
  return jsonb_build_object('room_id', r.id, 'code', r.code);
end $$;

create or replace function public.join_room(p_code text, p_name text, p_avatar text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := game_private.uid();
  n  text := game_private.clean_name(p_name);
  a  text := game_private.clean_avatar(p_avatar);
  r  public.rooms;
  p  public.room_players;
begin
  select * into r from public.rooms where code = upper(btrim(coalesce(p_code, ''))) for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  perform game_private.upsert_profile(me, n, a);

  select * into p from public.room_players where room_id = r.id and user_id = me;
  if found then
    if p.kicked then raise exception 'KICKED'; end if;
    -- reconnect / rejoin: keep score and round progress
    update public.room_players set has_left = false, name = n, avatar = a where room_id = r.id and user_id = me;
  else
    if game_private.active_count(r.id) >= (r.settings->>'max_players')::int then
      raise exception 'ROOM_FULL';
    end if;
    insert into public.room_players(room_id, user_id, name, avatar) values (r.id, me, n, a);
  end if;

  insert into game_private.room_presence(room_id, user_id) values (r.id, me)
  on conflict (room_id, user_id) do update set last_seen = now();

  -- a room with no active owner gets this player as owner
  if not exists (select 1 from public.room_players
                  where room_id = r.id and user_id = r.owner_id and not kicked and not has_left) then
    update public.rooms set owner_id = me where id = r.id;
  end if;
  return jsonb_build_object('room_id', r.id, 'code', r.code);
end $$;

create or replace function public.leave_room(p_room uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
declare me uuid := game_private.uid();
begin
  perform game_private.assert_member(p_room, me);
  perform 1 from public.rooms where id = p_room for update;
  update public.room_players set has_left = true where room_id = p_room and user_id = me;
  perform game_private.after_player_removed(p_room);
end $$;

create or replace function public.kick_player(p_room uuid, p_target uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
declare me uuid := game_private.uid();
begin
  perform game_private.assert_owner(p_room, me);
  if p_target = me then raise exception 'CANNOT_KICK_SELF'; end if;
  update public.room_players set kicked = true where room_id = p_room and user_id = p_target;
  if not found then raise exception 'NOT_IN_ROOM'; end if;
  perform game_private.after_player_removed(p_room);
end $$;

create or replace function public.update_settings(p_room uuid, p_settings jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me uuid := game_private.uid(); r public.rooms; s jsonb;
begin
  r := game_private.assert_owner(p_room, me);
  if r.phase not in ('lobby', 'final') then raise exception 'GAME_IN_PROGRESS'; end if;
  s := game_private.clean_settings(p_settings);
  if (s->>'max_players')::int < game_private.active_count(p_room) then
    s := jsonb_set(s, '{max_players}', to_jsonb(least(15, game_private.active_count(p_room))));
  end if;
  update public.rooms set settings = s, updated_at = now() where id = p_room;
  return s;
end $$;

create or replace function public.start_game(p_room uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
declare me uuid := game_private.uid(); r public.rooms; g uuid;
begin
  r := game_private.assert_owner(p_room, me);
  if r.phase not in ('lobby', 'final') then raise exception 'GAME_IN_PROGRESS'; end if;
  if game_private.active_count(p_room) < game_private.min_players(r.settings->>'mode') then
    raise exception 'NOT_ENOUGH_PLAYERS';
  end if;
  insert into public.games(room_id, code, mode) values (p_room, r.code, r.settings->>'mode') returning id into g;
  update public.room_players
     set score = 0, played_game = false, in_round = false, answered = false, voted = false, guessed = false
   where room_id = p_room;
  update public.rooms set round_no = 0, game_id = g, current_round_id = null where id = p_room;
  perform game_private.start_round(p_room);
end $$;

-- owner ends the game early (results are still saved)
create or replace function public.end_game(p_room uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
declare me uuid := game_private.uid(); r public.rooms;
begin
  r := game_private.assert_owner(p_room, me);
  if r.phase in ('lobby', 'final') then return; end if;
  if r.phase in ('reveal') then perform game_private.score_round(p_room); end if;
  perform game_private.end_game(p_room);
end $$;

-- owner sends everyone back to the lobby after a game
create or replace function public.back_to_lobby(p_room uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
declare me uuid := game_private.uid(); r public.rooms;
begin
  r := game_private.assert_owner(p_room, me);
  if r.phase <> 'final' then raise exception 'GAME_IN_PROGRESS'; end if;
  update public.room_players set score = 0, in_round = false, answered = false, voted = false, guessed = false
   where room_id = p_room;
  update public.rooms set round_no = 0, current_round_id = null where id = p_room;
  perform game_private.set_phase(p_room, 'lobby', null);
end $$;

create or replace function public.submit_answer(p_room uuid, p_answer text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := game_private.uid();
  p  public.room_players := game_private.assert_member(p_room, me);
  r  public.rooms;
  a  text := btrim(regexp_replace(coalesce(p_answer, ''), '\s+', ' ', 'g'));
begin
  select * into r from public.rooms where id = p_room for update;
  if r.phase <> 'answer' then raise exception 'WRONG_PHASE'; end if;
  if not p.in_round then raise exception 'NOT_IN_ROUND'; end if;
  if char_length(a) < 1 or char_length(a) > 120 then raise exception 'INVALID_ANSWER'; end if;
  update game_private.round_players set answer = a, answered_at = now()
   where round_id = r.current_round_id and user_id = me and answer is null;
  if not found then raise exception 'ALREADY_ANSWERED'; end if;
  update public.room_players set answered = true where room_id = p_room and user_id = me;
  if game_private.phase_complete(p_room) then perform game_private.go_next(p_room); end if;
end $$;

create or replace function public.cast_vote(p_room uuid, p_targets uuid[])
returns void language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := game_private.uid();
  p  public.room_players := game_private.assert_member(p_room, me);
  r  public.rooms;
  rd game_private.rounds;
  t  uuid[];
begin
  select * into r from public.rooms where id = p_room for update;
  if r.phase <> 'voting' then raise exception 'WRONG_PHASE'; end if;
  if not p.in_round then raise exception 'NOT_IN_ROUND'; end if;
  select * into rd from game_private.rounds where id = r.current_round_id;
  select coalesce(array_agg(distinct x), '{}') into t from unnest(coalesce(p_targets, '{}')) x;
  if cardinality(t) <> rd.num_different then raise exception 'INVALID_VOTE'; end if;
  if me = any(t) then raise exception 'INVALID_VOTE'; end if;
  if exists (select 1 from unnest(t) x
              where not exists (select 1 from game_private.round_players rp
                                 where rp.round_id = rd.id and rp.user_id = x)) then
    raise exception 'INVALID_VOTE';
  end if;
  update game_private.round_players set vote_targets = t, voted_at = now()
   where round_id = rd.id and user_id = me and vote_targets is null;
  if not found then raise exception 'ALREADY_VOTED'; end if;
  update public.room_players set voted = true where room_id = p_room and user_id = me;
  if game_private.phase_complete(p_room) then perform game_private.go_next(p_room); end if;
end $$;

-- different player's bonus guess (reveal phase)
create or replace function public.submit_guess(p_room uuid, p_option int)
returns void language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := game_private.uid();
  p  public.room_players := game_private.assert_member(p_room, me);
  r  public.rooms;
begin
  select * into r from public.rooms where id = p_room for update;
  if r.phase <> 'reveal' then raise exception 'WRONG_PHASE'; end if;
  if p_option is null or p_option < 0 or p_option > 3 then raise exception 'INVALID_GUESS'; end if;
  update game_private.round_players set guess = p_option
   where round_id = r.current_round_id and user_id = me and is_different and guess is null;
  if not found then raise exception 'CANNOT_GUESS'; end if;
  update public.room_players set guessed = true where room_id = p_room and user_id = me;
end $$;

-- called by any client when its timer runs out. Only moves on when the
-- server agrees that time is up (or everyone is done) and the room is still
-- in the phase the client saw, so 15 clients calling it at once is safe.
create or replace function public.advance_phase(p_room uuid, p_phase text, p_round int)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare me uuid := game_private.uid(); r public.rooms;
begin
  perform game_private.assert_member(p_room, me);
  select * into r from public.rooms where id = p_room for update;
  if r.phase <> p_phase or r.round_no <> p_round or r.phase in ('lobby', 'final') then return false; end if;
  if now() >= r.phase_ends_at - interval '1 second' or game_private.phase_complete(p_room) then
    perform game_private.go_next(p_room);
    return true;
  end if;
  return false;
end $$;

-- owner may skip the reading, discussion and results screens
create or replace function public.skip_phase(p_room uuid, p_phase text, p_round int)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare me uuid := game_private.uid(); r public.rooms;
begin
  r := game_private.assert_owner(p_room, me);
  if r.phase <> p_phase or r.round_no <> p_round then return false; end if;
  if r.phase not in ('question', 'discussion', 'results') then raise exception 'CANNOT_SKIP'; end if;
  perform game_private.go_next(p_room);
  return true;
end $$;

create or replace function public.send_chat(p_room uuid, p_body text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := game_private.uid();
  p  public.room_players := game_private.assert_member(p_room, me);
  r  public.rooms;
  b  text := btrim(coalesce(p_body, ''));
begin
  select * into r from public.rooms where id = p_room;
  -- no chat while people read and answer, so nobody can just paste their question
  if r.phase in ('question', 'answer') then raise exception 'CHAT_CLOSED'; end if;
  if char_length(b) < 1 or char_length(b) > 200 then raise exception 'INVALID_MESSAGE'; end if;
  if exists (select 1 from public.chat_messages
              where room_id = p_room and user_id = me and created_at > now() - interval '700 milliseconds') then
    raise exception 'RATE_LIMIT';
  end if;
  insert into public.chat_messages(room_id, user_id, name, avatar, body) values (p_room, me, p.name, p.avatar, b);
end $$;

create or replace function public.heartbeat(p_room uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
declare me uuid := game_private.uid(); r public.rooms;
begin
  perform game_private.assert_member(p_room, me);
  insert into game_private.room_presence(room_id, user_id) values (p_room, me)
  on conflict (room_id, user_id) do update set last_seen = now();
  -- owner gone for 60s+ -> the room moves to whoever is still here
  select * into r from public.rooms where id = p_room;
  if r.owner_id <> me and not exists (
       select 1 from game_private.room_presence
        where room_id = p_room and user_id = r.owner_id and last_seen > now() - interval '60 seconds') then
    update public.rooms set owner_id = me where id = p_room and owner_id = r.owner_id;
  end if;
end $$;

-- ---------- reads ----------

create or replace function public.get_room_state(p_room uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := game_private.uid(); r public.rooms;
begin
  perform game_private.assert_member(p_room, me);
  select * into r from public.rooms where id = p_room;
  return jsonb_build_object(
    'server_now', now(),
    'me', me,
    'room', jsonb_build_object(
      'id', r.id, 'code', r.code, 'owner_id', r.owner_id, 'phase', r.phase, 'round_no', r.round_no,
      'phase_started_at', r.phase_started_at, 'phase_ends_at', r.phase_ends_at, 'settings', r.settings),
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id', p.user_id, 'name', p.name, 'avatar', p.avatar, 'score', p.score,
               'in_round', p.in_round, 'answered', p.answered, 'voted', p.voted, 'guessed', p.guessed,
               'connected', coalesce(pr.last_seen > now() - interval '35 seconds', false))
             order by p.joined_at)
        from public.room_players p
        left join game_private.room_presence pr on pr.room_id = p.room_id and pr.user_id = p.user_id
       where p.room_id = p_room and not p.kicked and not p.has_left), '[]'::jsonb)
  );
end $$;

-- the caller's own secret question for the current round
create or replace function public.get_my_round(p_room uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := game_private.uid();
  r  public.rooms;
  rd game_private.rounds;
  rp game_private.round_players;
begin
  perform game_private.assert_member(p_room, me);
  select * into r from public.rooms where id = p_room;
  if r.current_round_id is null or r.phase = 'lobby' then return null; end if;
  select * into rd from game_private.rounds where id = r.current_round_id;
  select * into rp from game_private.round_players where round_id = rd.id and user_id = me;
  if not found then
    return jsonb_build_object('round_no', rd.round_no, 'participating', false, 'num_different', rd.num_different);
  end if;
  return jsonb_build_object(
    'round_no', rd.round_no,
    'participating', true,
    'num_different', rd.num_different,
    'question', case when rp.is_different
                     then jsonb_build_object('ar', rd.diff_ar, 'en', rd.diff_en)
                     else jsonb_build_object('ar', rd.normal_ar, 'en', rd.normal_en) end,
    'answer', rp.answer,
    'votes', to_jsonb(rp.vote_targets),
    'guess', rp.guess,
    -- you only learn whether you were different once it is revealed
    'is_different', case when r.phase in ('reveal', 'results', 'final') then rp.is_different end
  );
end $$;

-- answers of the current round, shuffled, without names unless allowed
create or replace function public.get_answers(p_room uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me   uuid := game_private.uid();
  r    public.rooms;
  rd   game_private.rounds;
  show boolean;
begin
  perform game_private.assert_member(p_room, me);
  select * into r from public.rooms where id = p_room;
  if r.phase not in ('discussion', 'voting', 'reveal', 'results', 'final') or r.current_round_id is null then
    return '[]'::jsonb;
  end if;
  select * into rd from game_private.rounds where id = r.current_round_id;
  show := r.phase in ('reveal', 'results', 'final') or (r.settings->>'anonymous_answers') = 'false';
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'key', md5(rd.salt || rp.user_id::text),
             'text', rp.answer,
             'mine', rp.user_id = me,
             'user_id', case when show or rp.user_id = me then rp.user_id end)
           order by md5(rd.salt || rp.user_id::text))
      from game_private.round_players rp where rp.round_id = rd.id), '[]'::jsonb);
end $$;

-- who was different, the votes, the guess and (after the guess) the questions
create or replace function public.get_reveal(p_room uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me     uuid := game_private.uid();
  r      public.rooms;
  rd     game_private.rounds;
  i_diff boolean;
  done   boolean;
  res    jsonb;
begin
  perform game_private.assert_member(p_room, me);
  select * into r from public.rooms where id = p_room;
  if r.phase not in ('reveal', 'results', 'final') or r.current_round_id is null then return null; end if;
  select * into rd from game_private.rounds where id = r.current_round_id;
  select coalesce(bool_or(is_different), false) into i_diff
    from game_private.round_players where round_id = rd.id and user_id = me;
  done := r.phase in ('results', 'final');

  res := jsonb_build_object(
    'round_no', rd.round_no,
    'num_different', rd.num_different,
    'different_ids', (select coalesce(jsonb_agg(user_id), '[]'::jsonb) from game_private.round_players
                       where round_id = rd.id and is_different),
    'votes', (select coalesce(jsonb_agg(jsonb_build_object('voter_id', user_id, 'targets', to_jsonb(vote_targets))), '[]'::jsonb)
                from game_private.round_players where round_id = rd.id and vote_targets is not null),
    'tally', (select coalesce(jsonb_agg(jsonb_build_object('user_id', t.user_id, 'votes', t.votes, 'caught', t.caught)), '[]'::jsonb)
                from game_private.tally(rd.id) t),
    'i_am_different', i_diff
  );

  -- the normal question stays hidden while the different player is guessing it
  if i_diff and not done then
    res := res || jsonb_build_object('guess_options', rd.guess_options,
                                     'my_guess', (select guess from game_private.round_players
                                                   where round_id = rd.id and user_id = me));
  end if;

  if done then
    res := res || jsonb_build_object(
      'normal_question', jsonb_build_object('ar', rd.normal_ar, 'en', rd.normal_en),
      'different_question', jsonb_build_object('ar', rd.diff_ar, 'en', rd.diff_en),
      'guess_options', rd.guess_options,
      'guess_correct', rd.guess_correct,
      'guesses', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'guess', guess)), '[]'::jsonb)
                    from game_private.round_players where round_id = rd.id and is_different),
      'points', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'points', points)), '[]'::jsonb)
                   from game_private.round_players where round_id = rd.id));
  end if;
  return res;
end $$;

create or replace function public.get_my_stats()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select to_jsonb(p) - 'id' from public.profiles p where p.id = auth.uid()), '{}'::jsonb);
$$;

create or replace function public.get_my_history(p_limit int default 20)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'ended_at' desc), '[]'::jsonb) from (
    select jsonb_build_object(
             'game_id', g.id, 'code', g.code, 'mode', g.mode, 'started_at', g.started_at,
             'ended_at', g.ended_at, 'rounds', g.rounds_played, 'my_score', gp.score,
             'my_rank', gp.rank, 'won', gp.won, 'players', jsonb_array_length(g.scoreboard),
             'scoreboard', g.scoreboard) as x
      from public.game_players gp join public.games g on g.id = gp.game_id
     where gp.user_id = auth.uid() and g.ended_at is not null
     order by g.ended_at desc
     limit least(greatest(coalesce(p_limit, 20), 1), 50)
  ) s;
$$;

-- -------------------------------------------------------------
-- permissions: only signed-in users (anonymous sign-in counts)
-- can call the public API; private helpers are callable by no one.
-- -------------------------------------------------------------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in (
       'update_profile','create_room','join_room','leave_room','kick_player','update_settings',
       'start_game','end_game','back_to_lobby','submit_answer','cast_vote','submit_guess',
       'advance_phase','skip_phase','send_chat','heartbeat','get_room_state','get_my_round',
       'get_answers','get_reveal','get_my_stats','get_my_history')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'game_private' and p.proname <> 'is_member'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
