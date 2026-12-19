import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import type { PhaseProps } from '../screens/Room';
import { useI18n } from '../lib/i18n';
import { api } from '../lib/api';
import { rankPlayers } from '../lib/game';
import { play } from '../lib/sound';
import { Avatar } from '../components/Avatar';
import { Button, Card } from '../components/ui';

function Confetti() {
  const pieces = useMemo(
    () => Array.from({ length: 60 }, (_, i) => ({
      left: Math.random() * 100,
      delay: Math.random() * 1.5,
      dur: 2.5 + Math.random() * 2,
      color: ['#a78bfa', '#f472b6', '#fb923c', '#34d399', '#38bdf8', '#facc15'][i % 6],
      rot: Math.random() * 360,
    })),
    [],
  );
  return (
    <div className="pointer-events-none fixed inset-0 z-40 overflow-hidden" aria-hidden>
      {pieces.map((p, i) => (
        <span
          key={i}
          className="confetti absolute -top-4 h-3 w-2 rounded-sm"
          style={{ left: `${p.left}%`, background: p.color, animationDelay: `${p.delay}s`, animationDuration: `${p.dur}s`, transform: `rotate(${p.rot}deg)` }}
        />
      ))}
    </div>
  );
}

export function FinalPhase({ data, roomId, me, isOwner, run }: PhaseProps) {
  const { d } = useI18n();
  const { state } = data;
  const [busy, setBusy] = useState(false);
  const ranked = rankPlayers(state!.players);
  const top = ranked[0]?.score ?? 0;
  const winners = ranked.filter((p) => p.score === top && top > 0);
  const iWon = winners.some((w) => w.user_id === me);
  const podium = ranked.slice(0, 3);
  // show 2nd, 1st, 3rd like a real podium
  const order = [podium[1], podium[0], podium[2]].filter(Boolean);
  const heights = ['h-24', 'h-32', 'h-16'];

  useEffect(() => { play(iWon ? 'win' : 'phase'); }, [iWon]);

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      {winners.length > 0 && <Confetti />}
      <div className="text-center">
        <div className="text-sm font-bold uppercase tracking-widest text-white/50">{winners.length > 1 ? d.winners : d.winner}</div>
        <h2 className={`text-gradient font-black ${winners.length > 1 ? 'text-2xl' : 'text-4xl'}`} dir="auto">{winners.map((w) => w.name).join(' · ') || '—'}</h2>
      </div>

      <div className="flex items-end justify-center gap-3 pt-4">
        {order.map((p) => {
          const place = ranked.indexOf(p);
          const slot = place === 0 ? 1 : place === 1 ? 0 : 2;
          return (
            <motion.div
              key={p.user_id}
              initial={{ y: 60, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.3 + (2 - slot) * 0.25, type: 'spring', damping: 14 }}
              className="flex w-24 flex-col items-center gap-1.5"
            >
              <span className="text-3xl">{['🥇', '🥈', '🥉'][p.rank - 1] ?? ''}</span>
              <Avatar avatar={p.avatar} size={place === 0 ? 72 : 56} ring={place === 0} />
              <div className="w-full truncate text-center text-sm font-bold" dir="auto">{p.name}</div>
              <div className={`w-full rounded-t-2xl bg-gradient-to-t from-violet-600/40 to-fuchsia-500/40 ${heights[slot]} grid place-items-center text-xl font-black`}>
                {p.score}
              </div>
            </motion.div>
          );
        })}
      </div>

      {ranked.length > 3 && (
        <Card className="space-y-1.5 p-3">
          {ranked.slice(3).map((p) => (
            <div key={p.user_id} className="flex items-center gap-3 rounded-xl px-2 py-1.5">
              <span className="w-6 text-center font-bold text-white/50">{p.rank}</span>
              <Avatar avatar={p.avatar} size={30} />
              <span className="flex-1 truncate font-bold" dir="auto">{p.name}</span>
              <span className="font-black tabular-nums">{p.score}</span>
            </div>
          ))}
        </Card>
      )}

      {isOwner ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <Button size="lg" loading={busy} onClick={async () => { setBusy(true); await run(() => api.startGame(roomId)); setBusy(false); }}>
            🔁 {d.playAgain}
          </Button>
          <Button size="lg" variant="secondary" onClick={() => run(() => api.backToLobby(roomId))}>🏠 {d.backToLobby}</Button>
        </div>
      ) : (
        <div className="rounded-2xl bg-white/5 p-4 text-center font-bold text-white/70">⏳ {d.waitingHostNext}</div>
      )}
    </div>
  );
}
