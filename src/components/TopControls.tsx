import { useState } from 'react';
import { useI18n } from '../lib/i18n';
import { useMuted } from '../lib/sound';
import { StatsModal } from './StatsModal';

const btn = 'grid h-10 min-w-10 place-items-center rounded-full bg-white/10 px-2.5 text-sm font-bold hover:bg-white/20 transition';

export function TopControls({ showStats = true }: { showStats?: boolean }) {
  const { d, toggle } = useI18n();
  const [muted, setMuted] = useMuted();
  const [statsOpen, setStatsOpen] = useState(false);
  return (
    <div className="flex items-center gap-2">
      {showStats && (
        <button className={btn} onClick={() => setStatsOpen(true)} title={d.myStats} aria-label={d.myStats}>📊</button>
      )}
      <button className={btn} onClick={() => setMuted(!muted)} title={d.sound} aria-label={d.sound}>
        {muted ? '🔇' : '🔊'}
      </button>
      <button className={btn} onClick={toggle}>{d.language}</button>
      {showStats && <StatsModal open={statsOpen} onClose={() => setStatsOpen(false)} />}
    </div>
  );
}
