import { useEffect, useRef, useState } from 'react';
import { formatSeconds, phaseProgress, secondsLeft } from '../lib/game';
import { play } from '../lib/sound';

// circular countdown that follows the server clock
export function Timer({ startedAt, endsAt, offset, size = 56, tick = true }: {
  startedAt: string | null; endsAt: string | null; offset: number; size?: number; tick?: boolean;
}) {
  const [, force] = useState(0);
  const lastTick = useRef(-1);
  useEffect(() => {
    const iv = setInterval(() => force((x) => x + 1), 200);
    return () => clearInterval(iv);
  }, []);
  const left = secondsLeft(endsAt, offset);
  const prog = phaseProgress(startedAt, endsAt, offset);
  useEffect(() => {
    if (tick && left > 0 && left <= 5 && left !== lastTick.current) play('tick');
    lastTick.current = left;
  }, [left, tick]);

  if (!endsAt) return null;
  const r = size / 2 - 4;
  const c = 2 * Math.PI * r;
  const urgent = left <= 5;
  return (
    <div className={`relative grid place-items-center ${urgent && left > 0 ? 'animate-pulse' : ''}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0.12)" strokeWidth={5} fill="none" />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={5} strokeLinecap="round"
          stroke={urgent ? '#fb7185' : 'url(#timerGrad)'}
          strokeDasharray={c} strokeDashoffset={c * prog}
          style={{ transition: 'stroke-dashoffset 0.2s linear' }}
        />
        <defs>
          <linearGradient id="timerGrad" x1="0" x2="1" y1="0" y2="1">
            <stop offset="0%" stopColor="#a78bfa" />
            <stop offset="100%" stopColor="#f472b6" />
          </linearGradient>
        </defs>
      </svg>
      <span className={`absolute font-extrabold tabular-nums ${urgent ? 'text-rose-300' : ''}`} style={{ fontSize: size * 0.3 }}>
        {formatSeconds(left)}
      </span>
    </div>
  );
}
