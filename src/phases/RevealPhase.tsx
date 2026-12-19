import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { PhaseProps } from '../screens/Room';
import { useI18n } from '../lib/i18n';
import { api } from '../lib/api';
import { play } from '../lib/sound';
import { Avatar } from '../components/Avatar';
import { Spinner } from '../App';

export function RevealPhase({ data, roomId, run }: PhaseProps) {
  const { d, t, lang } = useI18n();
  const { reveal, state } = data;
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);

  // client-side drama: drum roll while the votes "count", then the reveal
  useEffect(() => {
    play('drum');
    const a = setTimeout(() => { setStep(1); play('reveal'); }, 2600);
    return () => clearTimeout(a);
  }, []);

  if (!reveal) return <div className="grid place-items-center py-20"><Spinner /></div>;

  const players = state!.players;
  const byId = (id: string) => players.find((p) => p.user_id === id);
  const maxVotes = Math.max(1, ...reveal.tally.map((x) => x.votes));
  const tally = [...reveal.tally].sort((a, b) => b.votes - a.votes);
  const differents = reveal.different_ids;

  async function guess(i: number) {
    if (busy) return;
    setBusy(true);
    const ok = await run(() => api.submitGuess(roomId, i));
    if (ok) { play('submit'); await data.reloadReveal(); }
    setBusy(false);
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <h2 className="text-center text-2xl font-black">
        {step === 0 ? d.countingVotes : differents.length > 1 ? d.theDifferentWere : d.theDifferentWas}
      </h2>

      {/* vote bars */}
      <div className="space-y-2">
        {tally.map((row, i) => {
          const p = byId(row.user_id);
          const isDiff = step >= 1 && differents.includes(row.user_id);
          return (
            <motion.div
              key={row.user_id}
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.08 }}
              className={`flex items-center gap-3 rounded-2xl p-2 transition-colors duration-500 ${isDiff ? 'bg-orange-500/20 ring-2 ring-orange-400' : 'bg-white/5'}`}
            >
              <Avatar avatar={p?.avatar ?? '❔|0'} size={36} />
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex justify-between text-sm font-bold">
                  <span className="truncate" dir="auto">{p?.name ?? '—'}</span>
                  <span className="tabular-nums text-white/70">{t(d.votesN, { n: row.votes })}</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-white/10">
                  <motion.div
                    className={`h-full rounded-full ${isDiff ? 'bg-orange-400' : 'bg-gradient-to-r from-violet-400 to-fuchsia-400'}`}
                    initial={{ width: 0 }}
                    animate={{ width: `${(row.votes / maxVotes) * 100}%` }}
                    transition={{ duration: 1.8, delay: 0.3, ease: 'easeOut' }}
                  />
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* the big reveal */}
      <AnimatePresence>
        {step >= 1 && (
          <motion.div className="flex flex-wrap justify-center gap-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {differents.map((id, i) => {
              const p = byId(id);
              const row = reveal.tally.find((x) => x.user_id === id);
              const caught = Boolean(row?.caught);
              return (
                <motion.div
                  key={id}
                  initial={{ rotateY: 180, scale: 0.5 }}
                  animate={{ rotateY: 0, scale: 1 }}
                  transition={{ type: 'spring', damping: 12, stiffness: 120, delay: i * 0.3 }}
                  style={{ transformPerspective: 800 }}
                  className="relative flex w-40 flex-col items-center gap-2 rounded-3xl bg-gradient-to-br from-orange-500/30 to-fuchsia-600/30 p-4 ring-2 ring-orange-400/60"
                >
                  <Avatar avatar={p?.avatar ?? '❔|0'} size={72} />
                  <div className="font-black" dir="auto">{p?.name ?? '—'}</div>
                  <motion.div
                    initial={{ scale: 3, opacity: 0, rotate: -20 }}
                    animate={{ scale: 1, opacity: 1, rotate: -8 }}
                    transition={{ delay: 0.6 + i * 0.3, type: 'spring', damping: 10 }}
                    className={`rounded-lg border-2 px-3 py-0.5 text-lg font-black uppercase ${caught ? 'border-rose-400 text-rose-300' : 'border-emerald-400 text-emerald-300'}`}
                  >
                    {caught ? d.caught : d.escaped}
                  </motion.div>
                </motion.div>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>

      {/* bonus guess for the different player */}
      {step >= 1 && reveal.i_am_different && reveal.guess_options && (
        <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 1 }} className="rounded-3xl bg-white/[0.06] p-4">
          <div className="mb-1 text-center text-lg font-black">🕵️ {d.youWereDifferent}</div>
          <div className="mb-3 text-center text-sm text-white/70">{d.guessTitle}</div>
          <div className="grid gap-2">
            {reveal.guess_options.map((o, i) => {
              const picked = reveal.my_guess === i;
              const locked = reveal.my_guess != null;
              return (
                <button
                  key={i}
                  disabled={locked || busy}
                  onClick={() => guess(i)}
                  className={`rounded-2xl border p-3 text-start font-bold transition ${
                    picked ? 'border-fuchsia-400 bg-fuchsia-500/25' : 'border-white/10 bg-white/5 hover:bg-white/10'
                  } disabled:cursor-default ${locked && !picked ? 'opacity-50' : ''}`}
                >
                  {o[lang]}
                </button>
              );
            })}
          </div>
          {reveal.my_guess != null && <div className="mt-3 text-center text-sm font-bold text-emerald-300">✓ {d.guessLocked}</div>}
        </motion.div>
      )}
      {step >= 1 && !reveal.i_am_different && (
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.2 }} className="text-center text-white/60">
          <span className="me-2 inline-block animate-spin">🤔</span>{d.isGuessing}
        </motion.p>
      )}
    </div>
  );
}
