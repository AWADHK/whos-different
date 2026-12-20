import { motion } from 'framer-motion';
import { useI18n } from '../lib/i18n';
import type { Answer, Bilingual, Player } from '../lib/types';
import { Avatar } from '../components/Avatar';

export function QuestionCard({ question, label, big }: { question?: Bilingual; label?: string; big?: boolean }) {
  const { lang, d } = useI18n();
  return (
    <motion.div
      initial={{ rotateY: 90, opacity: 0 }}
      animate={{ rotateY: 0, opacity: 1 }}
      transition={{ type: 'spring', damping: 16, stiffness: 120 }}
      style={{ transformPerspective: 900 }}
      className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-violet-600 via-fuchsia-600 to-orange-500 p-[2px] shadow-2xl shadow-fuchsia-500/20"
    >
      <div className={`rounded-[calc(1.5rem-2px)] bg-[#1a1535]/90 text-center ${big ? 'px-6 py-10' : 'px-5 py-5'}`}>
        <div className="mb-2 text-xs font-bold uppercase tracking-widest text-fuchsia-300">🔒 {label ?? d.yourSecretQuestion}</div>
        <div className={`font-black leading-snug ${big ? 'text-3xl sm:text-4xl' : 'text-xl sm:text-2xl'}`}>
          {question ? question[lang] : '…'}
        </div>
      </div>
    </motion.div>
  );
}

export function AnswerGrid({ answers, players, highlight }: { answers: Answer[]; players: Player[]; highlight?: Set<string> }) {
  const { d } = useI18n();
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {answers.map((a, i) => {
        const author = a.user_id ? players.find((p) => p.user_id === a.user_id) : undefined;
        const hot = a.user_id ? highlight?.has(a.user_id) : false;
        return (
          <motion.div
            key={a.key}
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ delay: i * 0.07 }}
            className={`flex items-center gap-3 rounded-2xl border p-3 ${
              hot ? 'border-orange-400 bg-orange-500/15' : a.mine ? 'border-fuchsia-400/60 bg-fuchsia-500/10' : 'border-white/10 bg-white/[0.06]'
            }`}
          >
            {author ? <Avatar avatar={author.avatar} size={36} /> : (
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-sm font-black text-white/60">{i + 1}</span>
            )}
            <div className="min-w-0 flex-1">
              {(author || a.mine) && (
                <div className="text-[11px] font-bold text-white/50" dir="auto">{a.mine ? d.yourAnswer : author?.name}</div>
              )}
              {hot && <div className="mb-0.5 inline-block rounded-full bg-orange-400/25 px-2 text-[11px] font-black text-orange-200">🕵️ {d.differentBadge}</div>}
              <div className={`break-words text-lg font-bold ${a.text ? '' : 'text-white/35 italic'}`} dir="auto">
                {a.text ?? d.noAnswer}
              </div>
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}

export function Spectating() {
  const { d } = useI18n();
  return (
    <div className="rounded-3xl bg-white/5 p-8 text-center">
      <div className="mb-2 text-5xl">👀</div>
      <p className="font-bold text-white/80">{d.spectating}</p>
    </div>
  );
}
