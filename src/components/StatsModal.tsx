import { useEffect, useState } from 'react';
import { Modal } from './ui';
import { Avatar } from './Avatar';
import { useI18n } from '../lib/i18n';
import { api } from '../lib/api';
import type { HistoryEntry, Stats } from '../lib/types';

export function StatsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { d, t, lang } = useI18n();
  const [stats, setStats] = useState<Stats | null>(null);
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFailed(false);
    Promise.all([api.stats(), api.history()])
      .then(([s, h]) => { setStats(s); setHistory(h); })
      .catch(() => setFailed(true));
  }, [open]);

  const items: [string, number | undefined, string][] = [
    [d.gamesPlayed, stats?.games_played, '🎮'],
    [d.wins, stats?.wins, '🏆'],
    [d.totalPoints, stats?.total_points, '⭐'],
    [d.roundsPlayed, stats?.rounds_played, '🔁'],
    [d.correctVotes, stats?.correct_votes, '🎯'],
    [d.timesDifferent, stats?.times_different, '🕵️'],
    [d.timesEscaped, stats?.times_escaped, '🏃'],
  ];
  const dateFmt = new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en', { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <Modal open={open} onClose={onClose} title={d.myStats} wide>
      {failed && <p className="text-rose-300">{d.errors.UNKNOWN}</p>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {items.map(([label, value, icon]) => (
          <div key={label} className="rounded-2xl bg-white/5 p-3">
            <div className="text-xl">{icon}</div>
            <div className="text-2xl font-black tabular-nums">{value ?? (stats ? 0 : '…')}</div>
            <div className="text-xs text-white/60">{label}</div>
          </div>
        ))}
      </div>

      <h3 className="mb-2 mt-6 text-lg font-extrabold">{d.history}</h3>
      {history && history.length === 0 && <p className="text-sm text-white/50">{d.noHistory}</p>}
      <div className="space-y-2">
        {history?.map((g) => (
          <div key={g.game_id} className="rounded-2xl bg-white/5">
            <button
              type="button"
              className="flex w-full items-center gap-3 p-3 text-start"
              onClick={() => setOpenId(openId === g.game_id ? null : g.game_id)}
            >
              <span className="text-2xl">{g.won ? '🏆' : g.my_rank <= 3 ? '🥈' : '🎲'}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{d.modes[g.mode].name} · {t(d.rank, { n: g.my_rank })}</span>
                <span className="block text-xs text-white/50">{dateFmt.format(new Date(g.ended_at))} · {g.players} {d.players} · {g.rounds} {d.rounds}</span>
              </span>
              <span className="font-black tabular-nums">{g.my_score} <span className="text-xs font-normal text-white/50">{d.pts}</span></span>
            </button>
            {openId === g.game_id && (
              <div className="space-y-1 border-t border-white/10 p-3">
                {g.scoreboard.map((p) => (
                  <div key={p.user_id} className="flex items-center gap-2 text-sm">
                    <span className="w-6 text-center font-bold text-white/60">{p.rank}</span>
                    <Avatar avatar={p.avatar} size={24} />
                    <span className="flex-1 truncate" dir="auto">{p.name}</span>
                    <span className="font-bold tabular-nums">{p.score}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </Modal>
  );
}
