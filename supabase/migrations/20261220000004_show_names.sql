-- Players asked to see who wrote each answer, so names on answers are now ON by default.
-- (The host can still hide them with "Hide names on answers" in the room settings.)
create or replace function game_private.clean_settings(p jsonb)
returns jsonb language plpgsql immutable set search_path = public, pg_temp as $$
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
    'anonymous_answers', case when s->>'anonymous_answers' = 'true' then true else false end,
    'categories',        to_jsonb(cats)
  );
end $$;
revoke all on function game_private.clean_settings(jsonb) from public, anon, authenticated;

-- rooms that already exist switch to showing names too
update public.rooms set settings = jsonb_set(settings, '{anonymous_answers}', 'false'::jsonb)
 where settings ? 'anonymous_answers';
