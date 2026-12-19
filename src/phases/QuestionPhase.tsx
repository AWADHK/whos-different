import { motion } from 'framer-motion';
import type { PhaseProps } from '../screens/Room';
import { useI18n } from '../lib/i18n';
import { api } from '../lib/api';
import { Button } from '../components/ui';
import { QuestionCard, Spectating } from './shared';

export function QuestionPhase({ data, roomId, isOwner, run }: PhaseProps) {
  const { d } = useI18n();
  const { round, state } = data;
  if (round && !round.participating) return <Spectating />;
  return (
    <div className="mx-auto max-w-xl space-y-5 pt-4">
      <QuestionCard question={round?.question} big />
      <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.6 }} className="text-center text-white/70">
        🤫 {d.dontShow}
      </motion.p>
      <p className="text-center text-sm text-white/40">{d.getReady}</p>
      {isOwner && (
        <div className="text-center">
          <Button size="sm" variant="ghost" onClick={() => run(() => api.skip(roomId, 'question', state!.room.round_no))}>{d.skip} ⏭</Button>
        </div>
      )}
    </div>
  );
}
