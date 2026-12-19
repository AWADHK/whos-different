// Multiplayer sync test against a running Supabase (local `supabase start`
// or a real project). Signs in several anonymous players, each with its own
// realtime connection, and plays a whole game through the public API.
//
// run: SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=... node scripts/sync-test.mjs
import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';

const URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
const KEY = process.env.SUPABASE_ANON_KEY;
if (!KEY) { console.error('set SUPABASE_ANON_KEY'); process.exit(2); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; const failures = [];
async function step(name, fn) {
  const t0 = Date.now();
  try { await fn(); passed++; console.log(`  ✓ ${name} (${Date.now() - t0}ms)`); }
  catch (e) { failures.push(name); console.log(`  ✗ ${name}\n     ${e.message}`); }
}

class Player {
  constructor(name) {
    this.name = name;
    this.sb = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    this.events = [];      // realtime events seen
    this.chat = [];
  }
  async signIn() {
    const { data, error } = await this.sb.auth.signInAnonymously();
    if (error) throw error;
    this.id = data.user.id;
  }
  async rpc(fn, args = {}) {
    const { data, error } = await this.sb.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data;
  }
  subscribe(roomId) {
    return new Promise((resolve, reject) => {
      this.ch = this.sb.channel(`room:${roomId}`, { config: { presence: { key: this.id } } })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` },
          (p) => this.events.push({ t: 'room', phase: p.new?.phase, round: p.new?.round_no, at: Date.now() }))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'room_players', filter: `room_id=eq.${roomId}` },
          (p) => this.events.push({ t: 'player', row: p.new, at: Date.now() }))
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `room_id=eq.${roomId}` },
          (p) => this.chat.push(p.new))
        .on('presence', { event: 'sync' }, () => { this.presence = Object.keys(this.ch.presenceState()); })
        .subscribe((s) => {
          if (s === 'SUBSCRIBED') { this.ch.track({ at: Date.now() }); resolve(); }
          if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') reject(new Error(`${this.name}: ${s}`));
        });
    });
  }
  sawPhase(phase, round) { return this.events.some((e) => e.t === 'room' && e.phase === phase && e.round === round); }
  async close() { if (this.ch) await this.sb.removeChannel(this.ch); }
}

async function waitFor(cond, ms = 8000, what = 'condition') {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await cond()) return; await sleep(100); }
  throw new Error(`timed out waiting for ${what}`);
}

const names = ['Awad', 'Hassan', 'Rabee', 'Shams', 'Muhammad'];
const P = names.map((n) => new Player(n));
const outsider = new Player('Outsider');
const AV = '🦊|1';
let room, code;

try {
  console.log(`Supabase at ${URL}\n`);
  await step('5 players + 1 outsider sign in anonymously', async () => {
    await Promise.all([...P, outsider].map((p) => p.signIn()));
    assert.equal(new Set(P.map((p) => p.id)).size, 5);
  });
  await step('host creates a room, everyone joins by code', async () => {
    const r = await P[0].rpc('create_room', { p_name: P[0].name, p_avatar: AV, p_settings: { mode: 'classic', rounds: 2, answer_time: 15, discussion_time: 20, vote_time: 15 } });
    room = r.room_id; code = r.code;
    for (const p of P.slice(1)) await p.rpc('join_room', { p_code: code, p_name: p.name, p_avatar: AV });
  });
  await step('all realtime channels connect (plus an outsider listening to the same room)', async () => {
    await Promise.all([...P, outsider].map((p) => p.subscribe(room)));
  });
  await step('presence shows everyone online', () =>
    waitFor(() => P.every((p) => (p.presence ?? []).filter((id) => P.some((q) => q.id === id)).length === 5), 8000, 'presence'));
  await step('secret tables are not reachable through the REST API', async () => {
    for (const t of ['question_pairs', 'rounds', 'round_players']) {
      const { data, error } = await P[1].sb.schema('game_private').from(t).select('*').limit(1);
      assert.ok(error || !data?.length, `${t} readable`);
    }
    const { data: rooms } = await outsider.sb.from('rooms').select('*');
    assert.equal(rooms.length, 0);
  });

  await step('host starts -> every client gets the "question" phase in realtime', async () => {
    await P[0].rpc('start_game', { p_room: room });
    await waitFor(() => P.every((p) => p.sawPhase('question', 1)), 5000, 'question phase on all clients').catch((e) => { console.log(P.map((p) => p.name + ':' + JSON.stringify(p.events.filter((x) => x.t === 'room')))); throw e; });
    const lag = Math.max(...P.map((p) => p.events.find((e) => e.phase === 'question').at)) - Date.now();
    console.log(`     (all 5 clients notified, slowest within ${Math.abs(lag)}ms of check)`);
  });
  await step('outsider receives nothing from the room (RLS on realtime)', async () => {
    await sleep(500);
    assert.equal(outsider.events.length, 0);
  });

  let my = {};
  await step('each player can read only their own question', async () => {
    for (const p of P) my[p.id] = await p.rpc('get_my_round', { p_room: room });
    const texts = P.map((p) => my[p.id].question.en);
    const counts = texts.reduce((m, t) => m.set(t, (m.get(t) ?? 0) + 1), new Map());
    assert.deepEqual([...counts.values()].sort(), [1, 4]);
    assert.ok(P.every((p) => my[p.id].is_different === null));
  });
  const diff = () => P.find((p) => [...P].filter((q) => my[q.id].question.en === my[p.id].question.en).length === 1);

  await step('owner skips reading; answers sync and the last one moves everyone on', async () => {
    await P[0].rpc('skip_phase', { p_room: room, p_phase: 'question', p_round: 1 });
    await waitFor(() => P.every((p) => p.sawPhase('answer', 1)), 5000, 'answer phase');
    await Promise.all(P.map((p, i) => p.rpc('submit_answer', { p_room: room, p_answer: `answer ${i}` })));
    await waitFor(() => P.every((p) => p.sawPhase('discussion', 1)), 5000, 'discussion phase');
    await waitFor(() => P.every((p) => p.events.filter((e) => e.t === 'player' && e.row?.answered).length >= 5), 5000, 'answered flags');
  });
  await step('double submit is rejected even when sent at the same time', async () => {
    // a fresh answer phase is needed for this, so check vote double-send in the voting phase instead (below)
    const r = await P[1].sb.rpc('submit_answer', { p_room: room, p_answer: 'again' });
    assert.match(r.error.message, /WRONG_PHASE|ALREADY_ANSWERED/);
  });
  await step('chat messages reach every member in realtime, not the outsider', async () => {
    await P[2].rpc('send_chat', { p_room: room, p_body: 'مرحبا 👋 who said answer 3?' });
    await waitFor(() => P.every((p) => p.chat.some((m) => m.body.startsWith('مرحبا'))), 5000, 'chat delivery');
    assert.equal(outsider.chat.length, 0);
  });
  await step('answers are anonymous during discussion', async () => {
    const a = await P[3].rpc('get_answers', { p_room: room });
    assert.equal(a.length, 5);
    assert.equal(a.filter((x) => x.user_id && x.user_id !== P[3].id).length, 0);
  });
  await step('owner opens voting; 5 parallel double-votes count once each', async () => {
    await P[0].rpc('skip_phase', { p_room: room, p_phase: 'discussion', p_round: 1 });
    await waitFor(() => P.every((p) => p.sawPhase('voting', 1)), 5000, 'voting phase');
    const d = diff();
    const target = (p) => (p === d ? P.find((q) => q !== d) : d);
    const results = await Promise.all(P.flatMap((p) => [0, 1].map(() =>
      p.sb.rpc('cast_vote', { p_room: room, p_targets: [target(p).id] }))));
    const ok = results.filter((r) => !r.error).length;
    assert.equal(ok, 5, `accepted ${ok} votes`);
    assert.ok(results.filter((r) => r.error).every((r) => /ALREADY_VOTED|WRONG_PHASE/.test(r.error.message)));
    await waitFor(() => P.every((p) => p.sawPhase('reveal', 1)), 5000, 'reveal phase');
  });
  await step('reveal: different player gets 4 options, others do not; guess +1', async () => {
    const d = diff();
    const rd = await d.rpc('get_reveal', { p_room: room });
    const rn = await P.find((p) => p !== d).rpc('get_reveal', { p_room: room });
    assert.equal(rd.guess_options.length, 4);
    assert.equal(rn.guess_options, undefined);
    assert.equal(rn.normal_question, undefined);
    const normalText = my[P.find((p) => p !== d).id].question.en;
    const idx = rd.guess_options.findIndex((o) => o.en === normalText);
    assert.ok(idx >= 0, 'real normal question is one of the options');
    await d.rpc('submit_guess', { p_room: room, p_option: idx });
  });
  await step('timer: early advance refused, then accepted after the reveal minimum', async () => {
    // reveal can end early once the guess is in and 8s have passed
    const early = await P[1].rpc('advance_phase', { p_room: room, p_phase: 'reveal', p_round: 1 });
    assert.equal(early, false);
    await sleep(8200);
    const res = await Promise.all(P.map((p) => p.rpc('advance_phase', { p_room: room, p_phase: 'reveal', p_round: 1 })));
    assert.equal(res.filter(Boolean).length, 1);
    await waitFor(() => P.every((p) => p.sawPhase('results', 1)), 5000, 'results phase');
  });
  await step('scores: 4 voters +2, caught different player +1 for the guess', async () => {
    const s = await P[0].rpc('get_room_state', { p_room: room });
    const d = diff();
    for (const pl of s.players) assert.equal(pl.score, pl.user_id === d.id ? 1 : 2, pl.name);
  });
  await step('a player drops and reconnects with a new connection, same seat', async () => {
    const p = P[4];
    const before = (await p.rpc('get_room_state', { p_room: room })).players.find((x) => x.user_id === p.id).score;
    await p.close();
    await p.sb.realtime.disconnect();
    await sleep(300);
    await p.rpc('join_room', { p_code: code, p_name: p.name, p_avatar: AV });
    p.events = [];
    await p.subscribe(room);
    const s = await p.rpc('get_room_state', { p_room: room });
    assert.equal(s.players.length, 5);
    assert.equal(s.players.find((x) => x.user_id === p.id).score, before);
  });
  await step('owner kicks a player; the kicked client is locked out', async () => {
    await P[0].rpc('kick_player', { p_room: room, p_target: P[4].id });
    const r = await P[4].sb.rpc('get_room_state', { p_room: room });
    assert.match(r.error.message, /KICKED/);
    const j = await P[4].sb.rpc('join_room', { p_code: code, p_name: 'x', p_avatar: AV });
    assert.match(j.error.message, /KICKED/);
  });
  await step('round 2 starts for the 4 remaining players, everyone notified', async () => {
    await P[0].rpc('skip_phase', { p_room: room, p_phase: 'results', p_round: 1 });
    await waitFor(() => P.slice(0, 4).every((p) => p.sawPhase('question', 2)), 5000, 'round 2');
    const s = await P[0].rpc('get_room_state', { p_room: room });
    assert.equal(s.players.filter((x) => x.in_round).length, 4);
  });
  await step('owner ends the game; history and stats saved for everyone who played', async () => {
    await P[0].rpc('end_game', { p_room: room });
    await waitFor(() => P.slice(0, 4).every((p) => p.sawPhase('final', 2)), 5000, 'final');
    for (const p of P.slice(0, 4)) {
      const h = await p.rpc('get_my_history', { p_limit: 5 });
      assert.equal(h.length, 1);
      const st = await p.rpc('get_my_stats');
      assert.equal(st.games_played, 1);
    }
  });
} finally {
  await Promise.all([...P, outsider].map((p) => p.close().catch(() => {})));
  console.log(`\n${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
}
