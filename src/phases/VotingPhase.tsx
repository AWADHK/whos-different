import { useState } from 'react';
import { motion } from 'framer-motion';
import type { PhaseProps } from '../screens/Room';
import { useI18n } from '../lib/i18n';
import { api } from '../lib/api';
import { toggleVote } from '../lib/game';
import { play } from '../lib/sound';
import { Button } from '../components/ui';
import { PlayerCard, StatusDot } from '../components/PlayerCard';
import { AnswerGrid, Spectating } from './shared';

export function VotingPhase({ data, roomId, me, run, isOnline }: PhaseProps) {
  const { d, t } = useI18n();
  const { state, round, answers } = data;
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [showAnswers, setShowAnswers] = useState(false);
  if (round && !round.participating) return <Spectating />;

  const k = round?.num_different ?? 1;
  const inRound = state!.players.filter((p) => p.in_round);
  const candidates = inRound.filter((p) => p.user_id !== me);
  const myVotes = round?.votes ?? null;
  const done = Boolean(myVotes?.length) || Boolean(state!.players.find((p) => p.user_id === me)?.voted);
  const votedCount = inRound.filter((p) => p.voted).length;

  async function confirm() {
    if (picked.length !== k || busy) return;
    setBusy(true);
    const ok = await run(() => api.castVote(roomId, picked));
    if (ok) { play('submit'); await data.reloadRound(); }
    setBusy(false);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="text-center">
        <h2 className="text-gradient text-3xl font-black">{d.whoIsDifferent}</h2>
        <p className="text-white/60">{k === 1 ? d.pickOne : t(d.pickN, { n: k })}</p>
      </div>

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
        {candidates.map((p) => {
          const chosen = done ? (myVotes ?? []).includes(p.user_id) : picked.includes(p.user_id);
          return (
            <PlayerCard
              key={p.user_id}
              player={p}
              online={isOnline(p)}
              selected={chosen}
              badge={<StatusDot done={p.voted} />}
              onClick={done ? undefined : () => { play('click'); setPicked((cur) => toggleVote(cur, p.user_id, k)); }}
            />
          );
        })}
      </div>

      {!done ? (
        <div className="sticky bottom-3 z-20">
          <Button size="lg" className="w-full" disabled={picked.length !== k} loading={busy} onClick={confirm}>
            🗳️ {d.confirmVote} ({picked.length}/{k})
          </Button>
        </div>
      ) : (
        <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="rounded-2xl bg-emerald-500/10 p-4 text-center">
          <div className="font-extrabold">✅ {d.voted}</div>
          <div className="text-sm text-white/60">{t(d.waitingOthers, { done: votedCount, total: inRound.length })}</div>
        </motion.div>
      )}

      <button onClick={() => setShowAnswers((v) => !v)} className="w-full rounded-2xl bg-white/5 py-2.5 text-sm font-bold text-white/70">
        📝 {d.answers} {showAnswers ? '▲' : '▼'}
      </button>
      {showAnswers && <AnswerGrid answers={answers} players={state!.players} />}
    </div>
  );
}
