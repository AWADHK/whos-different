import { useState } from 'react';
import { motion } from 'framer-motion';
import type { PhaseProps } from '../screens/Room';
import { useI18n } from '../lib/i18n';
import { api } from '../lib/api';
import { play } from '../lib/sound';
import { Button } from '../components/ui';
import { QuestionCard, Spectating } from './shared';

export function AnswerPhase({ data, roomId, run }: PhaseProps) {
  const { d, t } = useI18n();
  const { round, state } = data;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  if (round && !round.participating) return <Spectating />;

  const me = state!.players.find((p) => p.user_id === state!.me);
  const done = Boolean(round?.answer) || Boolean(me?.answered);
  const inRound = state!.players.filter((p) => p.in_round);
  const answered = inRound.filter((p) => p.answered).length;

  async function submit() {
    const a = text.trim();
    if (!a || busy) return;
    setBusy(true);
    const ok = await run(() => api.submitAnswer(roomId, a));
    if (ok) { play('submit'); await data.reloadRound(); }
    setBusy(false);
  }

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <QuestionCard question={round?.question} />
      {!done ? (
        <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="space-y-3">
          <label className="block text-sm font-bold text-white/70">{d.writeAnswer}</label>
          <textarea
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, 120))}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(); } }}
            rows={2}
            dir="auto"
            placeholder={d.answerPlaceholder}
            className="w-full resize-none rounded-2xl border border-white/10 bg-black/25 p-4 text-xl font-bold outline-none focus:border-fuchsia-400"
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs tabular-nums text-white/40">{text.length}/120</span>
            <Button type="submit" size="lg" disabled={!text.trim()} loading={busy} className="min-w-40">{d.submit} ✓</Button>
          </div>
        </form>
      ) : (
        <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="rounded-3xl bg-emerald-500/10 p-6 text-center">
          <div className="mb-2 text-5xl">✅</div>
          <div className="text-lg font-extrabold">{d.submitted}</div>
          {round?.answer && <div className="mt-2 text-xl font-bold text-white/80" dir="auto">“{round.answer}”</div>}
          <div className="mt-4 text-sm text-white/60">{t(d.waitingOthers, { done: answered, total: inRound.length })}</div>
        </motion.div>
      )}
    </div>
  );
}
