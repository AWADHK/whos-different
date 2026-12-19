import { motion } from 'framer-motion';
import { Avatar } from './Avatar';
import { useI18n } from '../lib/i18n';
import type { Player } from '../lib/types';

export function PlayerCard({ player, isOwner, isMe, online, badge, onKick, selected, onClick, dim, compact }: {
  player: Player;
  isOwner?: boolean;
  isMe?: boolean;
  online?: boolean;
  badge?: React.ReactNode;
  onKick?: () => void;
  selected?: boolean;
  onClick?: () => void;
  dim?: boolean;
  compact?: boolean;
}) {
  const { d } = useI18n();
  const Tag = onClick ? motion.button : motion.div;
  return (
    <Tag
      layout
      initial={{ scale: 0.85, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      exit={{ scale: 0.85, opacity: 0 }}
      whileTap={onClick ? { scale: 0.95 } : undefined}
      onClick={onClick}
      type={onClick ? 'button' : undefined}
      className={`relative flex flex-col items-center gap-1.5 rounded-2xl border p-3 text-center transition ${
        selected ? 'border-fuchsia-400 bg-fuchsia-500/20 shadow-lg shadow-fuchsia-500/20' : 'border-white/10 bg-white/[0.05]'
      } ${onClick ? 'cursor-pointer hover:bg-white/10' : ''} ${compact ? 'p-2' : ''}`}
    >
      <div className="relative">
        <Avatar avatar={player.avatar} size={compact ? 40 : 56} dim={dim || online === false} ring={selected} />
        {isOwner && <span className="absolute -top-3 left-1/2 -translate-x-1/2 text-lg" title={d.host}>👑</span>}
        {online !== undefined && (
          <span className={`absolute bottom-0 end-0 h-3.5 w-3.5 rounded-full border-2 border-[#16132e] ${online ? 'bg-emerald-400' : 'bg-zinc-500'}`} />
        )}
        {badge && <span className="absolute -bottom-1 -start-2">{badge}</span>}
      </div>
      <div className={`w-full truncate font-bold ${compact ? 'text-xs' : 'text-sm'}`} dir="auto">
        {player.name}
        {isMe && <span className="text-white/50"> ({d.you})</span>}
      </div>
      {online === false && !compact && <div className="text-[11px] text-white/40">{d.offline}</div>}
      {onKick && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onKick(); }}
          className="absolute end-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-black/40 text-xs text-white/70 hover:bg-rose-500 hover:text-white"
          aria-label={d.kick}
          title={d.kick}
        >
          ✕
        </button>
      )}
    </Tag>
  );
}

export function StatusDot({ done }: { done: boolean }) {
  return (
    <span className={`grid h-6 w-6 place-items-center rounded-full text-xs font-black shadow ${done ? 'bg-emerald-400 text-emerald-950' : 'bg-white/15 text-white/50'}`}>
      {done ? '✓' : '…'}
    </span>
  );
}
