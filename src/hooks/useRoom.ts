import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { api, GameError, type ErrorCode } from '../lib/api';
import type { Answer, ChatMessage, MyRound, Reveal, RoomState } from '../lib/types';
import { play } from '../lib/sound';

const FATAL: ErrorCode[] = ['KICKED', 'NOT_IN_ROOM', 'ROOM_NOT_FOUND'];
const ANSWER_PHASES = ['discussion', 'voting', 'reveal', 'results'];
const REVEAL_PHASES = ['reveal', 'results'];

export interface RoomData {
  state: RoomState | null;
  round: MyRound | null;
  answers: Answer[];
  reveal: Reveal | null;
  chat: ChatMessage[];
  online: Set<string> | null; // null until realtime presence is up
  offset: number;             // server clock - local clock (ms)
  fatal: ErrorCode | null;
  realtime: boolean;
  refresh: () => void;
  reloadRound: () => Promise<void>;
  reloadReveal: () => Promise<void>;
}

// Keeps one room in sync: realtime events from Postgres trigger a re-read
// of the state through the secure RPCs, with a slow poll as a safety net.
export function useRoom(roomId: string, me: string): RoomData {
  const [state, setState] = useState<RoomState | null>(null);
  const [round, setRound] = useState<MyRound | null>(null);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [online, setOnline] = useState<Set<string> | null>(null);
  const [offset, setOffset] = useState(0);
  const [fatal, setFatal] = useState<ErrorCode | null>(null);
  const [realtime, setRealtime] = useState(false);

  const loadedKey = useRef('');
  const inflight = useRef(false);
  const again = useRef(false);
  const lastChatId = useRef(0);
  const alive = useRef(true);

  const handleErr = useCallback((e: unknown) => {
    if (e instanceof GameError && FATAL.includes(e.code)) setFatal(e.code);
  }, []);

  const reloadRound = useCallback(async () => {
    try { setRound(await api.myRound(roomId)); } catch (e) { handleErr(e); }
  }, [roomId, handleErr]);

  const reloadReveal = useCallback(async () => {
    try { setReveal(await api.reveal(roomId)); } catch (e) { handleErr(e); }
  }, [roomId, handleErr]);

  const loadState = useCallback(async () => {
    const before = Date.now();
    const s = await api.roomState(roomId);
    const after = Date.now();
    if (!alive.current) return;
    // estimate the server clock from the middle of the request
    setOffset(Date.parse(s.server_now) - (before + after) / 2);
    setState(s);
    const key = `${s.room.phase}:${s.room.round_no}`;
    if (key !== loadedKey.current) {
      const ph = s.room.phase;
      const [r, a, rv] = await Promise.all([
        ph === 'lobby' ? null : api.myRound(roomId),
        ANSWER_PHASES.includes(ph) ? api.answers(roomId) : [],
        REVEAL_PHASES.includes(ph) ? api.reveal(roomId) : null,
      ]);
      if (!alive.current) return;
      setRound(r);
      setAnswers(a);
      setReveal(rv);
      loadedKey.current = key;
    }
  }, [roomId]);

  const refresh = useCallback(() => {
    if (inflight.current) { again.current = true; return; }
    inflight.current = true;
    void (async () => {
      try {
        do {
          again.current = false;
          await loadState();
        } while (again.current);
      } catch (e) {
        handleErr(e);
      } finally {
        inflight.current = false;
      }
    })();
  }, [loadState, handleErr]);

  const addChat = useCallback((msgs: ChatMessage[]) => {
    if (!msgs.length) return;
    setChat((prev) => {
      const ids = new Set(prev.map((m) => m.id));
      const fresh = msgs.filter((m) => !ids.has(m.id));
      if (!fresh.length) return prev;
      if (fresh.some((m) => m.user_id !== me)) play('chat');
      const next = [...prev, ...fresh].sort((a, b) => a.id - b.id).slice(-150);
      lastChatId.current = next[next.length - 1].id;
      return next;
    });
  }, [me]);

  const pollChat = useCallback(async () => {
    try { addChat(await api.chat(roomId, lastChatId.current)); } catch (e) { handleErr(e); }
  }, [roomId, addChat, handleErr]);

  // first load + realtime subscription
  useEffect(() => {
    alive.current = true;
    loadedKey.current = '';
    lastChatId.current = 0;
    setChat([]);
    refresh();
    void pollChat();

    const ch = supabase.channel(`room:${roomId}`, { config: { presence: { key: me } } });
    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` }, () => refresh())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_players', filter: `room_id=eq.${roomId}` }, () => refresh())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `room_id=eq.${roomId}` },
        (payload) => addChat([payload.new as ChatMessage]))
      .on('presence', { event: 'sync' }, () => setOnline(new Set(Object.keys(ch.presenceState()))))
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setRealtime(true);
          void ch.track({ at: Date.now() });
          refresh();
          void pollChat();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setRealtime(false);
          setOnline(null);
        }
      });

    return () => {
      alive.current = false;
      void supabase.removeChannel(ch);
    };
  }, [roomId, me, refresh, pollChat, addChat]);

  // safety net: poll (faster when realtime is down), heartbeat, refresh on focus
  useEffect(() => {
    const poll = setInterval(() => {
      refresh();
      if (!realtime) void pollChat();
    }, realtime ? 5000 : 2000);
    const beat = () => api.heartbeat(roomId).catch(handleErr);
    void beat();
    const hb = setInterval(beat, 15000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') { refresh(); void beat(); void pollChat(); }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      clearInterval(poll);
      clearInterval(hb);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, [roomId, realtime, refresh, pollChat, handleErr]);

  // every client asks the server to move on when its timer hits zero;
  // the server checks the time itself and only the first call wins
  const phase = state?.room.phase;
  const roundNo = state?.room.round_no ?? 0;
  const endsAt = state?.room.phase_ends_at;
  const startedAt = state?.room.phase_started_at;
  const revealDone = Boolean(
    phase === 'reveal' && reveal && state &&
      reveal.different_ids.every((id) => {
        const p = state.players.find((x) => x.user_id === id);
        return !p || p.guessed;
      }),
  );
  useEffect(() => {
    if (!phase || !endsAt || phase === 'lobby' || phase === 'final') return;
    let lastCall = 0;
    let stopped = false;
    const iv = setInterval(() => {
      const now = Date.now() + offset;
      const timeUp = now >= Date.parse(endsAt);
      const earlyReveal = revealDone && startedAt != null && now >= Date.parse(startedAt) + 8500;
      if ((timeUp || earlyReveal) && Date.now() - lastCall > 3000) {
        lastCall = Date.now();
        setTimeout(() => {
          if (stopped) return;
          api.advance(roomId, phase, roundNo).then((moved) => { if (moved) refresh(); }).catch(handleErr);
        }, Math.random() * 600);
      }
    }, 300);
    return () => { stopped = true; clearInterval(iv); };
  }, [roomId, phase, roundNo, endsAt, startedAt, offset, revealDone, refresh, handleErr]);

  return { state, round, answers, reveal, chat, online, offset, fatal, realtime, refresh, reloadRound, reloadReveal };
}
