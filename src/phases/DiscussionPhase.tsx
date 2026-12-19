import { useState } from 'react';
import type { PhaseProps } from '../screens/Room';
import { useI18n } from '../lib/i18n';
import { api } from '../lib/api';
import { Button, Card } from '../components/ui';
import { Chat } from '../components/Chat';
import { AnswerGrid } from './shared';
import { useMinWidth } from '../hooks/useMedia';

export function DiscussionPhase({ data, roomId, me, isOwner, run }: PhaseProps) {
  const { d, lang } = useI18n();
  const { state, answers, round } = data;
  const [tab, setTab] = useState<'answers' | 'chat'>('answers');
  const wide = useMinWidth(1024);
  const unread = data.chat.length;

  const answersBlock = (
    <div className="space-y-3">
      <p className="text-center text-sm text-white/60">🗣️ {d.discussHint}</p>
      <AnswerGrid answers={answers} players={state!.players} />
      {round?.question && (
        <details className="rounded-2xl bg-white/5 px-4 py-3 text-sm">
          <summary className="cursor-pointer font-bold text-white/70">🔒 {d.myQuestion}</summary>
          <div className="mt-2 font-bold">{round.question[lang]}</div>
        </details>
      )}
      {isOwner && (
        <Button variant="secondary" className="w-full" onClick={() => run(() => api.skip(roomId, 'discussion', state!.room.round_no))}>
          🗳️ {d.startVoting}
        </Button>
      )}
    </div>
  );

  if (wide) {
    return (
      <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
        {answersBlock}
        <Card className="overflow-hidden"><Chat roomId={roomId} me={me} messages={data.chat} className="h-[65vh]" /></Card>
      </div>
    );
  }
  return (
    <div>
      <div className="mb-3 grid grid-cols-2 rounded-2xl bg-white/5 p-1">
        {(['answers', 'chat'] as const).map((k) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`rounded-xl py-2 text-sm font-bold transition ${tab === k ? 'bg-white/15' : 'text-white/60'}`}
          >
            {k === 'answers' ? `📝 ${d.answers}` : `💬 ${d.chat}${unread ? ` (${unread})` : ''}`}
          </button>
        ))}
      </div>
      {tab === 'answers' ? answersBlock : (
        <Card className="overflow-hidden"><Chat roomId={roomId} me={me} messages={data.chat} className="h-[60dvh]" /></Card>
      )}
    </div>
  );
}
