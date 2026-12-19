import { supabase, ensureSession } from './supabase';
import type { Answer, ChatMessage, HistoryEntry, MyRound, Phase, Reveal, RoomState, Settings, Stats } from './types';

// error codes raised by the database functions
export const ERROR_CODES = [
  'NOT_AUTHENTICATED', 'INVALID_NAME', 'INVALID_AVATAR', 'ROOM_NOT_FOUND', 'ROOM_FULL', 'KICKED',
  'NOT_IN_ROOM', 'NOT_OWNER', 'GAME_IN_PROGRESS', 'NOT_ENOUGH_PLAYERS', 'WRONG_PHASE', 'NOT_IN_ROUND',
  'INVALID_ANSWER', 'ALREADY_ANSWERED', 'INVALID_VOTE', 'ALREADY_VOTED', 'INVALID_GUESS', 'CANNOT_GUESS',
  'CANNOT_SKIP', 'CHAT_CLOSED', 'INVALID_MESSAGE', 'RATE_LIMIT', 'CANNOT_KICK_SELF', 'NO_QUESTIONS',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number] | 'NETWORK' | 'UNKNOWN';

export class GameError extends Error {
  constructor(public code: ErrorCode, message?: string) {
    super(message ?? code);
  }
}

export function toErrorCode(message: string | undefined): ErrorCode {
  if (!message) return 'UNKNOWN';
  const hit = ERROR_CODES.find((c) => message.includes(c));
  if (hit) return hit;
  if (/fetch|network|Failed to fetch|timeout/i.test(message)) return 'NETWORK';
  return 'UNKNOWN';
}

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  await ensureSession();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new GameError(toErrorCode(error.message), error.message);
  return data as T;
}

export const api = {
  createRoom: (name: string, avatar: string, settings?: Partial<Settings>) =>
    call<{ room_id: string; code: string }>('create_room', { p_name: name, p_avatar: avatar, p_settings: settings ?? {} }),
  joinRoom: (code: string, name: string, avatar: string) =>
    call<{ room_id: string; code: string }>('join_room', { p_code: code, p_name: name, p_avatar: avatar }),
  leaveRoom: (room: string) => call<void>('leave_room', { p_room: room }),
  kick: (room: string, target: string) => call<void>('kick_player', { p_room: room, p_target: target }),
  updateSettings: (room: string, settings: Settings) => call<Settings>('update_settings', { p_room: room, p_settings: settings }),
  startGame: (room: string) => call<void>('start_game', { p_room: room }),
  endGame: (room: string) => call<void>('end_game', { p_room: room }),
  backToLobby: (room: string) => call<void>('back_to_lobby', { p_room: room }),
  submitAnswer: (room: string, answer: string) => call<void>('submit_answer', { p_room: room, p_answer: answer }),
  castVote: (room: string, targets: string[]) => call<void>('cast_vote', { p_room: room, p_targets: targets }),
  submitGuess: (room: string, option: number) => call<void>('submit_guess', { p_room: room, p_option: option }),
  advance: (room: string, phase: Phase, round: number) =>
    call<boolean>('advance_phase', { p_room: room, p_phase: phase, p_round: round }),
  skip: (room: string, phase: Phase, round: number) =>
    call<boolean>('skip_phase', { p_room: room, p_phase: phase, p_round: round }),
  sendChat: (room: string, body: string) => call<void>('send_chat', { p_room: room, p_body: body }),
  heartbeat: (room: string) => call<void>('heartbeat', { p_room: room }),
  roomState: (room: string) => call<RoomState>('get_room_state', { p_room: room }),
  myRound: (room: string) => call<MyRound | null>('get_my_round', { p_room: room }),
  answers: (room: string) => call<Answer[]>('get_answers', { p_room: room }),
  reveal: (room: string) => call<Reveal | null>('get_reveal', { p_room: room }),
  stats: () => call<Stats>('get_my_stats'),
  history: () => call<HistoryEntry[]>('get_my_history', { p_limit: 20 }),
  updateProfile: (name: string, avatar: string) => call<void>('update_profile', { p_name: name, p_avatar: avatar }),

  // chat is read straight from the table (RLS lets only room members see it)
  async chat(room: string, afterId = 0): Promise<ChatMessage[]> {
    await ensureSession();
    let q = supabase.from('chat_messages').select('*').eq('room_id', room).order('id', { ascending: false }).limit(60);
    if (afterId) q = q.gt('id', afterId);
    const { data, error } = await q;
    if (error) throw new GameError(toErrorCode(error.message), error.message);
    return (data as ChatMessage[]).reverse();
  },
};
