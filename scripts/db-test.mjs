// Server-side game tests. Loads the real migrations into a throwaway local
// Postgres (with a small Supabase stand-in for auth.uid() and the roles), then
// plays games through the same RPCs the app calls, as different users.
//
// run: DATABASE_URL=postgres://postgres@localhost:54329/postgres npm run test:db
import pg from 'pg';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const adminUrl = process.env.DATABASE_URL ?? 'postgres://postgres@localhost:54329/postgres';
const DB = 'wd_test_' + Date.now();

const admin0 = new pg.Client({ connectionString: adminUrl });
await admin0.connect();
await admin0.query(`create database ${DB}`);
const dbUrl = adminUrl.replace(/\/[^/]*$/, '/' + DB);
const admin = new pg.Client({ connectionString: dbUrl });
await admin.connect();
const pool = new pg.Pool({ connectionString: dbUrl, max: 20 });

let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ✓', name); }
  catch (e) { failures.push(name); console.log('  ✗', name, '\n     ', e.message); }
}

// run SQL as a signed-in Supabase user (role authenticated + JWT sub)
async function as(user, sql, params = []) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query('set local role authenticated');
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(user ? { sub: user } : {})]);
    const r = await c.query(sql, params);
    await c.query('commit');
    return r.rows;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally { c.release(); }
}
const rpc = async (user, fn, args = []) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  const rows = await as(user, `select public.${fn}(${ph}) as v`, args);
  return rows[0].v;
};
async function expectErr(p, code) {
  try { await p; } catch (e) { assert.match(e.message, new RegExp(code)); return; }
  throw new Error(`expected error ${code}`);
}
const q = async (sql, params) => (await admin.query(sql, params)).rows;
const expire = (room) => q(`update public.rooms set phase_ends_at = now() - interval '2 seconds',
                                   phase_started_at = now() - interval '60 seconds' where id = $1`, [room]);
const room1 = async (room) => (await q('select * from public.rooms where id = $1', [room]))[0];

try {
  console.log('loading migrations');
  await admin.query(readFileSync(join(root, 'tests/db/supabase-stub.sql'), 'utf8'));
  for (const f of readdirSync(join(root, 'supabase/migrations')).sort()) {
    await admin.query(readFileSync(join(root, 'supabase/migrations', f), 'utf8'));
  }
  const U = Array.from({ length: 8 }, () => randomUUID());
  for (const u of U) await q('insert into auth.users(id) values ($1)', [u]);
  const [u1, u2, u3, u4, u5, u6, u7, u8] = U;
  const AV = '🦊|3';
  let room, code;

  console.log('\nrooms and lobby');
  await test('signed-out caller is refused', () => expectErr(rpc(null, 'create_room', ['A', AV, '{}']), 'NOT_AUTHENTICATED'));
  await test('owner creates a room with a 6-character code', async () => {
    const r = await rpc(u1, 'create_room', ['Awad', AV, JSON.stringify({ mode: 'classic', rounds: 2 })]);
    room = r.room_id; code = r.code;
    assert.match(code, /^[A-Z2-9]{6}$/);
  });
  await test('bad names are refused', () => expectErr(rpc(u2, 'join_room', [code, '   ', AV]), 'INVALID_NAME'));
  await test('unknown code is refused', () => expectErr(rpc(u2, 'join_room', ['ZZZZZZ', 'B', AV]), 'ROOM_NOT_FOUND'));
  await test('players join with the code (any case)', async () => {
    await rpc(u2, 'join_room', [code.toLowerCase(), 'Hassan', '🐼|1']);
    await rpc(u3, 'join_room', [code, 'Rabee', '🐸|2']);
    await rpc(u4, 'join_room', [code, 'Shams', '🦁|4']);
    const s = await rpc(u2, 'get_room_state', [room]);
    assert.equal(s.players.length, 4);
    assert.equal(s.room.owner_id, u1);
  });
  await test('joining twice is a reconnect, not a second seat', async () => {
    await rpc(u2, 'join_room', [code, 'Hassan', '🐼|1']);
    assert.equal((await rpc(u2, 'get_room_state', [room])).players.length, 4);
  });
  await test('settings are cleaned on the server', async () => {
    const s = await rpc(u1, 'update_settings', [room, JSON.stringify({ mode: 'hack', rounds: 999, answer_time: 'x', categories: ['food', 'nope'] })]);
    assert.equal(s.mode, 'classic'); assert.equal(s.rounds, 20); assert.equal(s.answer_time, 45);
    assert.deepEqual(s.categories, ['food']);
    assert.equal(s.anonymous_answers, false); // names on answers by default
    await rpc(u1, 'update_settings', [room, JSON.stringify({ mode: 'classic', rounds: 2, anonymous_answers: true })]);
  });
  await test('only the owner can change settings', () => expectErr(rpc(u2, 'update_settings', [room, '{}']), 'NOT_OWNER'));

  console.log('\nrow level security');
  await test('outsider cannot read the room', async () => {
    assert.equal((await as(u5, 'select * from public.rooms')).length, 0);
    assert.equal((await as(u5, 'select * from public.room_players')).length, 0);
    await expectErr(rpc(u5, 'get_room_state', [room]), 'NOT_IN_ROOM');
  });
  await test('member can read own room through RLS', async () => {
    assert.equal((await as(u2, 'select * from public.rooms')).length, 1);
    assert.equal((await as(u2, 'select * from public.room_players')).length, 4);
  });
  await test('questions and round secrets are not readable', async () => {
    await expectErr(as(u2, 'select * from game_private.question_pairs'), 'permission denied');
    await expectErr(as(u2, 'select * from game_private.rounds'), 'permission denied');
    await expectErr(as(u2, 'select * from game_private.round_players'), 'permission denied');
  });
  await test('direct writes are blocked', async () => {
    await expectErr(as(u2, `update public.room_players set score = 99 where user_id = $1`, [u2]), 'permission denied');
    await expectErr(as(u2, `update public.rooms set owner_id = $1`, [u2]), 'permission denied');
    await expectErr(as(u2, `insert into public.chat_messages(room_id,user_id,name,avatar,body) values ($1,$2,'x','x','x')`, [room, u2]), 'permission denied');
  });
  await test('private helpers cannot be called', () => expectErr(as(u2, 'select game_private.start_round($1)', [room]), 'permission denied'));

  console.log('\nround 1 (classic)');
  await test('only the owner can start', () => expectErr(rpc(u2, 'start_game', [room]), 'NOT_OWNER'));
  await test('owner starts the game', async () => {
    await rpc(u1, 'start_game', [room]);
    const r = await room1(room);
    assert.equal(r.phase, 'question'); assert.equal(r.round_no, 1);
  });
  let diff, normals, mine = {};
  await test('exactly one player gets the different question', async () => {
    const rows = await q('select user_id, is_different from game_private.round_players where round_id = (select current_round_id from public.rooms where id=$1)', [room]);
    assert.equal(rows.length, 4);
    assert.equal(rows.filter((r) => r.is_different).length, 1);
    diff = rows.find((r) => r.is_different).user_id;
    normals = rows.filter((r) => !r.is_different).map((r) => r.user_id);
  });
  await test('each player sees only their own question, never their role', async () => {
    for (const u of [u1, u2, u3, u4]) mine[u] = await rpc(u, 'get_my_round', [room]);
    const nq = mine[normals[0]].question.en;
    for (const u of normals) assert.equal(mine[u].question.en, nq);
    assert.notEqual(mine[diff].question.en, nq);
    for (const u of [u1, u2, u3, u4]) assert.equal(mine[u].is_different, null);
    assert.ok(mine[u1].question.ar && mine[u1].question.en);
  });
  await test('timer cannot be cut short by a player', async () => {
    assert.equal(await rpc(u2, 'advance_phase', [room, 'question', 1]), false);
    await expectErr(rpc(u2, 'skip_phase', [room, 'question', 1]), 'NOT_OWNER');
  });
  await test('owner can skip the reading screen', async () => {
    assert.equal(await rpc(u1, 'skip_phase', [room, 'question', 1]), true);
    assert.equal((await room1(room)).phase, 'answer');
  });
  await test('chat is closed while answering', () => expectErr(rpc(u2, 'send_chat', [room, 'my question is about fruit']), 'CHAT_CLOSED'));
  await test('answers are hidden while answering', async () => assert.deepEqual(await rpc(u2, 'get_answers', [room]), []));
  await test('one answer per player', async () => {
    await rpc(u1, 'submit_answer', [room, '  Mango  ']);
    await expectErr(rpc(u1, 'submit_answer', [room, 'Apple']), 'ALREADY_ANSWERED');
    await expectErr(rpc(u2, 'submit_answer', [room, '']), 'INVALID_ANSWER');
  });
  await test('late joiner waits for the next round', async () => {
    await rpc(u5, 'join_room', [code, 'Late', '🐙|5']);
    await expectErr(rpc(u5, 'submit_answer', [room, 'x']), 'NOT_IN_ROUND');
    assert.equal((await rpc(u5, 'get_my_round', [room])).participating, false);
  });
  await test('when everyone answered the game moves on by itself', async () => {
    await rpc(u2, 'submit_answer', [room, 'Banana']);
    await rpc(u3, 'submit_answer', [room, 'Carrot']);
    assert.equal((await room1(room)).phase, 'answer');
    await rpc(u4, 'submit_answer', [room, 'Grapes']);
    assert.equal((await room1(room)).phase, 'discussion');
  });
  await test('answers are shown shuffled and anonymous', async () => {
    const a = await rpc(u2, 'get_answers', [room]);
    assert.equal(a.length, 4);
    assert.equal(a.filter((x) => x.mine).length, 1);
    assert.equal(a.filter((x) => x.user_id && x.user_id !== u2).length, 0);
    assert.deepEqual(a.map((x) => x.text).sort(), ['Banana', 'Carrot', 'Grapes', 'Mango']);
  });
  await test('with names on (the default), everyone sees who wrote what', async () => {
    await rpc(u1, 'update_settings', [room, JSON.stringify({ mode: 'classic', rounds: 2 })]).catch(() => {}); // not allowed mid-game
    await q(`update public.rooms set settings = jsonb_set(settings, '{anonymous_answers}', 'false') where id = $1`, [room]);
    const a = await rpc(u2, 'get_answers', [room]);
    assert.equal(a.filter((x) => x.user_id).length, 4);
    await q(`update public.rooms set settings = jsonb_set(settings, '{anonymous_answers}', 'true') where id = $1`, [room]);
  });
  await test('chat works in discussion, with a rate limit', async () => {
    await rpc(u2, 'send_chat', [room, 'who said carrot?']);
    await expectErr(rpc(u2, 'send_chat', [room, 'again']), 'RATE_LIMIT');
    assert.equal((await as(u3, 'select body from public.chat_messages')).length, 1);
    assert.equal((await as(u8, 'select body from public.chat_messages')).length, 0);
  });
  await test('8 clients calling advance at the same moment move the game once', async () => {
    await expire(room);
    const res = await Promise.all([u1, u2, u3, u4, u1, u2, u3, u4].map((u) => rpc(u, 'advance_phase', [room, 'discussion', 1])));
    assert.equal(res.filter(Boolean).length, 1);
    assert.equal((await room1(room)).phase, 'voting');
  });
  await test('vote rules: not yourself, right count, only players in the round', async () => {
    await expectErr(rpc(u1, 'cast_vote', [room, [u1]]), 'INVALID_VOTE');
    await expectErr(rpc(u1, 'cast_vote', [room, [u2, u3]]), 'INVALID_VOTE');
    await expectErr(rpc(u1, 'cast_vote', [room, [u5]]), 'INVALID_VOTE');
    await expectErr(rpc(u5, 'cast_vote', [room, [u1]]), 'NOT_IN_ROUND');
  });
  await test('one vote per player', async () => {
    const t = normals[0] === u1 ? diff : (u1 === diff ? normals[0] : diff);
    await rpc(u1, 'cast_vote', [room, [t]]);
    await expectErr(rpc(u1, 'cast_vote', [room, [t]]), 'ALREADY_VOTED');
  });
  await test('everyone voted -> reveal; normal question stays hidden from the different player', async () => {
    for (const u of [u2, u3, u4]) {
      const t = u === diff ? normals.find((n) => n !== u) : diff;
      await rpc(u, 'cast_vote', [room, [t]]);
    }
    assert.equal((await room1(room)).phase, 'reveal');
    const rn = await rpc(normals[0], 'get_reveal', [room]);
    const rd = await rpc(diff, 'get_reveal', [room]);
    assert.deepEqual(rn.different_ids, [diff]);
    assert.equal(rn.guess_options, undefined);
    assert.equal(rn.normal_question, undefined);
    assert.equal(rd.guess_options.length, 4);
    assert.equal(rd.normal_question, undefined);
    assert.equal(rd.i_am_different, true);
  });
  await test('only the different player can guess, once', async () => {
    await expectErr(rpc(normals[0], 'submit_guess', [room, 0]), 'CANNOT_GUESS');
    const [{ guess_correct }] = await q('select guess_correct from game_private.rounds where id = (select current_round_id from public.rooms where id=$1)', [room]);
    await rpc(diff, 'submit_guess', [room, guess_correct]);
    await expectErr(rpc(diff, 'submit_guess', [room, guess_correct]), 'CANNOT_GUESS');
  });
  await test('scoring: caught different player gets only the guess bonus, voters +2', async () => {
    await expire(room);
    assert.equal(await rpc(u2, 'advance_phase', [room, 'reveal', 1]), true);
    const scores = Object.fromEntries((await q('select user_id, score from public.room_players where room_id=$1', [room])).map((r) => [r.user_id, r.score]));
    assert.equal(scores[diff], 1);
    for (const n of normals) assert.equal(scores[n], 2);
    assert.equal(scores[u5], 0);
    const rv = await rpc(u2, 'get_reveal', [room]);
    assert.ok(rv.normal_question.en && rv.different_question.en);
    assert.equal(rv.tally.find((t) => t.user_id === diff).caught, true);
  });

  console.log('\nkick, round 2, end of game');
  await test('only the owner kicks; kicked players are out for good', async () => {
    await expectErr(rpc(u2, 'kick_player', [room, u3]), 'NOT_OWNER');
    await rpc(u1, 'kick_player', [room, u5]);
    await expectErr(rpc(u5, 'get_room_state', [room]), 'KICKED');
    await expectErr(rpc(u5, 'join_room', [code, 'Late', '🐙|5']), 'KICKED');
    assert.equal((await as(u5, 'select * from public.rooms')).length, 0);
  });
  await test('results -> round 2 on the timer', async () => {
    await expire(room);
    await rpc(u3, 'advance_phase', [room, 'results', 1]);
    const r = await room1(room);
    assert.equal(r.phase, 'question'); assert.equal(r.round_no, 2);
  });
  await test('a stale client cannot push an old phase', async () => {
    await expire(room);
    assert.equal(await rpc(u3, 'advance_phase', [room, 'results', 1]), false);
  });
  await test('missed answers and votes do not block the game', async () => {
    for (const ph of ['question', 'answer', 'discussion', 'voting', 'reveal', 'results']) {
      await expire(room);
      assert.equal(await rpc(u2, 'advance_phase', [room, ph, 2]), true, ph);
    }
    assert.equal((await room1(room)).phase, 'final');
  });
  await test('different player who is not voted for escapes (+3)', async () => {
    const [{ user_id }] = await q(`select user_id from game_private.round_players rp join game_private.rounds r on r.id = rp.round_id
                                   where r.room_id=$1 and r.round_no=2 and rp.is_different`, [room]);
    const [{ points, caught }] = await q(`select points, caught from game_private.round_players rp join game_private.rounds r on r.id = rp.round_id
                                          where r.room_id=$1 and r.round_no=2 and rp.user_id=$2`, [room, user_id]);
    assert.equal(points, 3); assert.equal(caught, false);
  });
  await test('game over saves history and stats', async () => {
    const h = await rpc(u2, 'get_my_history', []);
    assert.equal(h.length, 1);
    assert.equal(h[0].rounds, 2);
    assert.equal(h[0].players, 4);
    const st = await rpc(u2, 'get_my_stats', []);
    assert.equal(st.games_played, 1); assert.equal(st.rounds_played, 2);
    const wins = (await q('select sum(wins)::int s from public.profiles'))[0].s;
    assert.ok(wins >= 1);
    assert.equal((await rpc(u5, 'get_my_history', [])).length, 0);
  });

  console.log('\ndouble trouble and expert');
  await test('double trouble needs 5 players', async () => {
    await rpc(u1, 'update_settings', [room, JSON.stringify({ mode: 'double', rounds: 1 })]);
    await expectErr(rpc(u1, 'start_game', [room]), 'NOT_ENOUGH_PLAYERS');
  });
  await test('double trouble: two different players, two votes each', async () => {
    await rpc(u6, 'join_room', [code, 'Muhammad', '🐯|6']);
    await rpc(u1, 'start_game', [room]);
    const rows = await q('select user_id, is_different from game_private.round_players where round_id = (select current_round_id from public.rooms where id=$1)', [room]);
    assert.equal(rows.length, 5);
    const d = rows.filter((r) => r.is_different).map((r) => r.user_id);
    assert.equal(d.length, 2);
    assert.equal((await room1(room)).round_no, 1);
    assert.equal((await rpc(u1, 'get_room_state', [room])).players.every((p) => p.score === 0), true);
    await rpc(u1, 'skip_phase', [room, 'question', 1]);
    for (const u of [u1, u2, u3, u4, u6]) await rpc(u, 'submit_answer', [room, 'x' + u.slice(0, 4)]);
    await rpc(u1, 'skip_phase', [room, 'discussion', 1]);
    const players = [u1, u2, u3, u4, u6];
    for (const u of players) {
      await expectErr(rpc(u, 'cast_vote', [room, [players.find((p) => p !== u)]]), 'INVALID_VOTE');
      const others = d.includes(u) ? players.filter((p) => !d.includes(p)).slice(0, 2) : d;
      await rpc(u, 'cast_vote', [room, others]);
    }
    await expire(room);
    await rpc(u2, 'advance_phase', [room, 'reveal', 1]);
    const pts = await q(`select user_id, points, caught from game_private.round_players where round_id = (select current_round_id from public.rooms where id=$1)`, [room]);
    for (const p of pts) {
      if (d.includes(p.user_id)) { assert.equal(p.caught, true); assert.equal(p.points, 0); }
      else assert.equal(p.points, 4);
    }
  });
  await test('expert mode uses the expert question pairs', async () => {
    await expire(room);
    await rpc(u2, 'advance_phase', [room, 'results', 1]);
    assert.equal((await room1(room)).phase, 'final');
    await rpc(u1, 'update_settings', [room, JSON.stringify({ mode: 'expert', rounds: 3 })]);
    await rpc(u1, 'start_game', [room]);
    const [{ expert }] = await q(`select qp.expert from game_private.rounds r join game_private.question_pairs qp on qp.id = r.pair_id
                                  where r.id = (select current_round_id from public.rooms where id=$1)`, [room]);
    assert.equal(expert, true);
  });

  console.log('\nleaving and reconnecting');
  await test('owner leaving hands the room to the next player', async () => {
    await rpc(u1, 'leave_room', [room]);
    assert.equal((await room1(room)).owner_id, u2);
  });
  await test('a player who comes back keeps their seat and score', async () => {
    await rpc(u1, 'join_room', [code, 'Awad', AV]);
    const s = await rpc(u1, 'get_room_state', [room]);
    assert.ok(s.players.some((p) => p.user_id === u1));
    assert.equal(s.room.owner_id, u2);
  });
  await test('game ends when too few players are left', async () => {
    for (const u of [u3, u4, u6]) await rpc(u, 'leave_room', [room]);
    assert.equal((await room1(room)).phase, 'final');
  });
  await test('heartbeat gives a silent owner\'s room to someone present', async () => {
    await q(`update game_private.room_presence set last_seen = now() - interval '5 minutes' where room_id=$1 and user_id=$2`, [room, u2]);
    await rpc(u1, 'heartbeat', [room]);
    assert.equal((await room1(room)).owner_id, u1);
  });
  await test('room full at the max player setting', async () => {
    const r2 = await rpc(u7, 'create_room', ['Seven', AV, JSON.stringify({ max_players: 3 })]);
    await rpc(u1, 'join_room', [r2.code, 'A', AV]);
    await rpc(u2, 'join_room', [r2.code, 'B', AV]);
    await expectErr(rpc(u8, 'join_room', [r2.code, 'C', AV]), 'ROOM_FULL');
  });
} catch (e) {
  failures.push('setup'); console.error(e);
} finally {
  await pool.end(); await admin.end();
  await admin0.query(`drop database if exists ${DB} with (force)`);
  await admin0.end();
  console.log(`\n${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
}
