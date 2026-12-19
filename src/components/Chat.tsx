import { useEffect, useRef, useState } from 'react';
import { Avatar } from './Avatar';
import { useI18n } from '../lib/i18n';
import { api, GameError } from '../lib/api';
import { useToast } from './ui';
import type { ChatMessage } from '../lib/types';

export function Chat({ roomId, me, messages, closed, className = '' }: {
  roomId: string; me: string; messages: ChatMessage[]; closed?: boolean; className?: string;
}) {
  const { d } = useI18n();
  const toast = useToast();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages.length]);

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      await api.sendChat(roomId, body);
      setText('');
    } catch (e) {
      toast(d.errors[e instanceof GameError ? e.code : 'UNKNOWN'], 'error');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className={`flex min-h-0 flex-col ${className}`}>
      <div ref={listRef} className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {messages.length === 0 && <p className="py-6 text-center text-sm text-white/40">{d.noMessages}</p>}
        {messages.map((m) => {
          const mine = m.user_id === me;
          return (
            <div key={m.id} className={`flex items-end gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
              <Avatar avatar={m.avatar} size={28} />
              <div className={`max-w-[78%] rounded-2xl px-3 py-2 text-sm ${mine ? 'bg-fuchsia-500/30' : 'bg-white/10'}`}>
                {!mine && <div className="text-xs font-bold text-white/60">{m.name}</div>}
                <div className="break-words whitespace-pre-wrap" dir="auto">{m.body}</div>
              </div>
            </div>
          );
        })}
      </div>
      <form
        className="flex gap-2 border-t border-white/10 p-2"
        onSubmit={(e) => { e.preventDefault(); void send(); }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, 200))}
          disabled={closed}
          dir="auto"
          placeholder={closed ? d.chatClosed : d.chatPlaceholder}
          className="h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/20 px-3 text-sm outline-none focus:border-fuchsia-400 disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={closed || !text.trim() || sending}
          className="h-11 rounded-xl bg-fuchsia-500 px-4 text-sm font-bold disabled:opacity-40"
        >
          {d.send}
        </button>
      </form>
    </div>
  );
}
