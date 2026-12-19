export type Phase = 'lobby' | 'question' | 'answer' | 'discussion' | 'voting' | 'reveal' | 'results' | 'final';
export type Mode = 'classic' | 'double' | 'expert';
export type Category = 'food' | 'movies' | 'games' | 'daily' | 'travel' | 'animals' | 'tech' | 'funny';
export const CATEGORIES: Category[] = ['food', 'movies', 'games', 'daily', 'travel', 'animals', 'tech', 'funny'];

export interface Settings {
  mode: Mode;
  rounds: number;
  answer_time: number;
  discussion_time: number;
  vote_time: number;
  max_players: number;
  anonymous_answers: boolean;
  categories: Category[];
}

export interface Player {
  user_id: string;
  name: string;
  avatar: string;
  score: number;
  in_round: boolean;
  answered: boolean;
  voted: boolean;
  guessed: boolean;
  connected: boolean;
}

export interface RoomState {
  server_now: string;
  me: string;
  room: {
    id: string;
    code: string;
    owner_id: string;
    phase: Phase;
    round_no: number;
    phase_started_at: string | null;
    phase_ends_at: string | null;
    settings: Settings;
  };
  players: Player[];
}

export interface Bilingual { ar: string; en: string }

export interface MyRound {
  round_no: number;
  participating: boolean;
  num_different: number;
  question?: Bilingual;
  answer?: string | null;
  votes?: string[] | null;
  guess?: number | null;
  is_different?: boolean | null;
}

export interface Answer {
  key: string;
  text: string | null;
  mine: boolean;
  user_id: string | null;
}

export interface Reveal {
  round_no: number;
  num_different: number;
  different_ids: string[];
  votes: { voter_id: string; targets: string[] }[];
  tally: { user_id: string; votes: number; caught: boolean }[];
  i_am_different: boolean;
  guess_options?: Bilingual[];
  my_guess?: number | null;
  normal_question?: Bilingual;
  different_question?: Bilingual;
  guess_correct?: number;
  guesses?: { user_id: string; guess: number | null }[];
  points?: { user_id: string; points: number }[];
}

export interface ChatMessage {
  id: number;
  room_id: string;
  user_id: string;
  name: string;
  avatar: string;
  body: string;
  created_at: string;
}

export interface Stats {
  display_name?: string;
  avatar?: string;
  games_played?: number;
  wins?: number;
  rounds_played?: number;
  correct_votes?: number;
  times_different?: number;
  times_escaped?: number;
  total_points?: number;
}

export interface HistoryEntry {
  game_id: string;
  code: string;
  mode: Mode;
  started_at: string;
  ended_at: string;
  rounds: number;
  my_score: number;
  my_rank: number;
  won: boolean;
  players: number;
  scoreboard: { user_id: string; name: string; avatar: string; score: number; rank: number; won: boolean }[];
}
