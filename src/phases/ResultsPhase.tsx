import { useEffect } from 'react';
import { motion } from 'framer-motion';
import type { PhaseProps } from '../screens/Room';
import { useI18n } from '../lib/i18n';
import { api } from '../lib/api';
import { rankPlayers } from '../lib/game';
import { play } from '../lib/sound';
import { Avatar } from '../components/Avatar';
import { Button, Card } from '../components/ui';
import { Spinner } from '../App';
import { AnswerGrid } from './shared';

export function ResultsPhase({ data, roomId, me, isOwner, run }: PhaseProps) {
  const { d, lang } = useI18n();
  const { reveal, state, answers } = data;
  const myPoints = reveal?.points?.find((p) => p.user_id === me)?.points ?? 0;

  useEffect(() => {
    if (reveal?.points) play(myPoints > 0 ? 'win' : 'lose');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(reveal?.points)]);

  if (!reveal || !reveal.normal_question) return <div className="grid place-items-center py-20"><Spinner /></div>;

  const players = state!.players;
  const room = state!.room;
  const last = room.round_no >= room.settings.rounds;
  const pointsOf = (id: string) => reveal.points?.find((p) => p.user_id === id)?.points ?? 0;
  const ranked = rankPlayers(players);
  const nameOf = (id: string) => players.find((p) => p.user_id === id)?.name ?? '—';

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      {/* who had the different question, by name */}
      <Card className="border-orange-400/50 bg-orange-500/15 p-4 text-center">
        <div className="mb-2 text-sm font-bold text-orange-200">
          🕵️ {reveal.different_ids.length > 1 ? d.theDifferentWere : d.theDifferentWas}
        </div>
        <div className="flex flex-wrap justify-center gap-4">
          {reveal.different_ids.map((id) => {
            const p = players.find((x) => x.user_id === id);
            return (
              <div key={id} className="flex items-center gap-2">
                <Avatar avatar={p?.avatar ?? '❔|0'} size={44} />
                <span className="text-2xl font-black" dir="auto">{p?.name ?? '—'}</span>
              </div>
            );
          })}
        </div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2">
        <Card className="p-4">
          <div className="mb-1 text-xs font-bold uppercase tracking-wider text-violet-300">👥 {d.normalQuestion}</div>
          <div className="text-lg font-black">{reveal.normal_question[lang]}</div>
        </Card>
        <Card className="border-orange-400/40 bg-orange-500/10 p-4">
          <div className="mb-1 text-xs font-bold uppercase tracking-wider text-orange-300">🕵️ {d.differentQuestion}</div>
          <div className="text-lg font-black">{reveal.different_question?.[lang]}</div>
        </Card>
      </div>

      <div className="space-y-1 text-center text-sm">
        {reveal.guesses?.map((g) => (
          <div key={g.user_id} className="text-white/70">
            <b dir="auto">{nameOf(g.user_id)}</b>{' '}
            {g.guess == null ? d.noGuess : g.guess === reveal.guess_correct ? `✅ ${d.guessedRight}` : `❌ ${d.guessedWrong}`}
          </div>
        ))}
      </div>

      {answers.length > 0 && (
        <div>
          <h3 className="mb-2 text-lg font-extrabold">📝 {d.whoAnsweredWhat}</h3>
          <AnswerGrid answers={answers} players={players} highlight={new Set(reveal.different_ids)} />
        </div>
      )}

      <Card className="p-4">
        <h3 className="mb-3 text-lg font-extrabold">🏆 {d.leaderboard}</h3>
        <div className="space-y-2">
          {ranked.map((p) => {
            const pts = pointsOf(p.user_id);
            const wasDiff = reveal.different_ids.includes(p.user_id);
            return (
              <motion.div
                layout
                key={p.user_id}
                className={`flex items-center gap-3 rounded-2xl p-2 ${p.user_id === me ? 'bg-fuchsia-500/15' : 'bg-white/5'}`}
              >
                <span className="w-7 text-center text-lg font-black text-white/60">{p.rank <= 3 ? ['🥇', '🥈', '🥉'][p.rank - 1] : p.rank}</span>
                <Avatar avatar={p.avatar} size={36} />
                <span className="min-w-0 flex-1 truncate font-bold" dir="auto">{p.name}{wasDiff && ' 🕵️'}</span>
                {pts > 0 && (
                  <motion.span
                    initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.4, type: 'spring' }}
                    dir="ltr"
                    className="rounded-full bg-emerald-400/20 px-2 py-0.5 text-sm font-black text-emerald-300"
                  >
                    +{pts}
                  </motion.span>
                )}
                <span className="w-12 text-end text-lg font-black tabular-nums">{p.score}</span>
              </motion.div>
            );
          })}
        </div>
      </Card>

      {isOwner && (
        <Button size="lg" className="w-full" onClick={() => run(() => api.skip(roomId, 'results', room.round_no))}>
          {last ? `🏁 ${d.finalResults}` : `➡️ ${d.nextRound}`}
        </Button>
      )}
    </div>
  );
}
