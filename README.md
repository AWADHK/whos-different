# من المختلف؟ — Who's Different?

لعبة جماعية للحفلات في الوقت الحقيقي، من 3 إلى 15 لاعباً، بالعربية (من اليمين لليسار) والإنجليزية.
A real-time multiplayer party game for 3–15 players, in Arabic (RTL) and English.

Everyone gets the same secret question… except one player (two in *Double Trouble*), whose question is slightly different. Nobody knows who, not even the different player. Answer, discuss, vote, and find out.

**Play:** https://awadhk.github.io/whos-different/

| Home | Lobby | Reveal | Results |
|---|---|---|---|
| ![](docs/home.png) | ![](docs/lobby.png) | ![](docs/reveal.png) | ![](docs/results.png) |

---

## التشغيل بسرعة (بالعربي)

1. **أنشئ مشروع Supabase مجاني** من [supabase.com](https://supabase.com).
2. من **Authentication → Sign In / Providers** فعّل **Allow anonymous sign-ins** (اللاعبون يدخلون كضيوف بدون إيميل).
3. من **SQL Editor** شغّل الملفات الثلاثة في مجلد `supabase/migrations` **بالترتيب**: `…001_schema.sql` ثم `…002_game_functions.sql` ثم `…003_seed_questions.sql`.
4. انسخ `.env.example` إلى `.env` وضع فيه **Project URL** و **anon / publishable key** (من زر **Connect** أو **Project Settings → API**).
5. شغّل:
   ```bash
   npm install
   npm run dev
   ```
   افتح الرابط، أنشئ غرفة، وشارك الرمز المكوّن من 6 أحرف أو رابط الدعوة مع أصحابك.

للنشر: `npm run build` ثم ارفع مجلد `dist` على Vercel أو Netlify أو Cloudflare Pages، وأضف نفس متغيرين البيئة هناك.

---

## Setup (English)

### 1. Supabase project (free tier is enough)

1. Create a project at [supabase.com](https://supabase.com).
2. **Authentication → Sign In / Providers → Allow anonymous sign-ins: ON.** Players join as guests; their session is kept in the browser, which is also how reconnecting works.
3. Run the migrations **in order**. Either:
   - **SQL Editor:** paste and run each file in `supabase/migrations/` (`001_schema`, `002_game_functions`, `003_seed_questions`), or
   - **CLI:** `npx supabase login`, `npx supabase link --project-ref <your-ref>`, `npx supabase db push`.
4. Realtime: migration 001 adds `rooms`, `room_players` and `chat_messages` to the `supabase_realtime` publication. You can check it under **Database → Publications**.
5. Optional: under **Authentication → Rate Limits**, raise "anonymous sign-ins per hour per IP" (default 30) if many people will play from the same Wi-Fi often.

### 2. App

```bash
cp .env.example .env      # then fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm install
npm run dev               # http://localhost:5173
```

**GitHub Pages:** `vite.config.ts` uses a relative `base`, so the build works from any sub-path. The live site is the `gh-pages` branch: build, then publish the contents of `dist/` there (with an empty `.nojekyll` file). `.env.production` holds only the public project URL and publishable key; never commit a secret/service-role key.

Production build: `npm run build` → static files in `dist/` (any static host; set the two `VITE_` variables in the host's settings). Invite links use the URL hash (`/#/r/ABC234`), so no rewrite rules are needed.

### Local Supabase instead (Docker)

```bash
npx supabase start        # uses supabase/config.jsonc (anonymous sign-ins already on) and applies the migrations
```
Put the printed `API_URL` and publishable/anon key in `.env.local`.

---

## How the game works

| Phase | What happens | Time |
|---|---|---|
| Lobby | Room code + invite link, players, settings, chat. Host can kick and start. | – |
| Question | Each player sees **only their own** question. | 7s (host can skip) |
| Answer | Everyone writes one answer. Moves on as soon as all have answered. | 15–180s |
| Discussion | Answers shown shuffled, each with the name of who wrote it (the host can hide names), plus chat. | 20–300s (host can skip) |
| Voting | Vote for 1 player (2 in Double Trouble). Moves on when all voted. | 15–120s |
| Reveal | Vote bars, the different player(s) revealed: caught or escaped. The different player gets a bonus guess: pick the others' question out of 4. | up to 25s |
| Results | Both questions, the guess result, points this round, leaderboard. | 15s (host can skip) |
| Next round / Final | Next round starts automatically; after the last one a podium, stats are saved. Host can play again. | – |

**Modes:** Classic (1 different), Double Trouble (2 different, 5+ players), Expert (near-identical question pairs).

**Scoring:** voted for a different player +2 (each) · different player not caught +3 · different player guessed the others' question +1.
A different player is *caught* when they got at least one vote and are among the top-voted (top 2 in Double Trouble, ties count as caught).

**Room settings (host):** mode, rounds (1–20), answer/discussion/vote timers, max players (3–15), hide names on answers, categories.

**Extras:** random emoji avatars, sound effects made with Web Audio (mute button), chat, player stats (games, wins, points, correct votes, times different, escapes), game history with scoreboards, Arabic/English switch.

## Architecture

```
React + TypeScript + Tailwind (Vite)
        │  supabase.rpc(...)            ← every action goes through a server function
        │  Realtime postgres_changes   ← rooms / room_players / chat_messages (RLS applies)
        │  Realtime presence           ← who is online
        ▼
Supabase (Postgres + Auth anonymous + Realtime)
  public.*        rooms, room_players, chat_messages, games, game_players, profiles  (read via RLS, members only)
  game_private.*  question_pairs, rounds, round_players, room_presence               (not exposed at all)
```

- **No trusted client.** Tables have no insert/update/delete rights for users; all writes are `security definer` functions (`create_room`, `join_room`, `start_game`, `submit_answer`, `cast_vote`, `submit_guess`, `advance_phase`, `kick_player`, …) that check the caller, the room phase and the rules.
- **Secrets stay secret.** Questions, who is different and the answers live in the private schema. `get_my_round` returns only *your* question and never tells you whether you're different until the reveal. Answers are returned shuffled with a per-round salted key; names are attached only when the room shows names or the round is revealed. The different player cannot see the normal question during the bonus guess. The question list itself is never sent to the browser.
- **One answer / one vote** per player is enforced in the database (`… where answer is null`), so even simultaneous requests count once.
- **Host-only:** start, settings, kick, skip, end game. If the host leaves or is offline 60s+, the room passes to another player.
- **Timers without a server process:** the phase end time is stored in the room. When a client's timer hits zero it calls `advance_phase(room, phase, round)`; the server checks its own clock and the expected phase under a row lock, so with 15 clients calling at once the game moves exactly once. Answer and voting phases also end early when everyone is done.
- **Reconnects:** the anonymous session is kept in localStorage; reopening the page or the invite link rejoins the same seat with the same score. A slow poll backs up realtime in case events are missed.
- **Mid-game joiners** watch the current round and play from the next one. A game ends automatically if too few players remain.

### Project layout

```
src/
  lib/          supabase client, typed API, i18n (ar/en), sounds, avatars, small game helpers
  hooks/        useRoom (realtime sync, polling, heartbeat, auto-advance)
  screens/      Home, Room
  phases/       Lobby, Question, Answer, Discussion, Voting, Reveal, Results, Final
  components/   UI kit, Avatar, PlayerCard, Timer, Chat, SettingsPanel, StatsModal
supabase/
  migrations/   001 schema + RLS, 002 game functions, 003 questions (generated)
  questions/    questions.json — 242 bilingual pairs, 8 categories, 64 expert pairs
scripts/        gen-seed.mjs, db-test.mjs, sync-test.mjs
e2e/            play.mjs (4 browsers play a full round)
tests/          unit tests (vitest)
```

### Editing questions

Edit `supabase/questions/questions.json` (`[expert 0|1, normal_ar, different_ar, normal_en, different_en]`), run `npm run gen:seed`, then run the regenerated `…003_seed_questions.sql` again. The server randomly decides each round which side of a pair the majority gets.

## Tests

| Command | What it checks |
|---|---|
| `npm test` | Unit tests: codes, timers with server clock offset, ranking, vote selection, translations complete in both languages, question database (≥200 pairs, all categories, expert pairs). |
| `npm run test:db` | Loads the real migrations into a throwaway local Postgres and plays games as different users: RLS, secret tables, host-only actions, one answer/vote, parallel advance calls, scoring in all 3 modes, kick, leave, reconnect, ownership handover, history and stats. Needs `DATABASE_URL` to a local Postgres superuser. |
| `node scripts/sync-test.mjs` | Against a running Supabase (`SUPABASE_URL`, `SUPABASE_ANON_KEY`): 5 anonymous players with their own realtime connections play through phases; checks realtime delivery, presence, RLS on realtime (outsider gets nothing), double votes sent in parallel, reconnect, kick, history. |
| `node e2e/play.mjs` | Needs Playwright and the dev server: 4 browsers (Arabic + English, phone + desktop) create, join, kick, change settings, answer, chat, refresh mid-game, vote, guess, see results, podium and stats. |

## Free tier notes

- Supabase free projects pause after a week with no activity; open the dashboard to resume.
- Realtime free quota (200 concurrent connections) fits many simultaneous rooms of 15.
- Old rooms are harmless; delete them in SQL if you want: `delete from public.rooms where updated_at < now() - interval '7 days';`
