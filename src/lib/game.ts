// small pure helpers used by the screens (unit tested in tests/game.test.ts)
import type { Mode, Player } from './types';

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// people type codes in lower case or with spaces/dashes; codes never use I, O, 0 or 1
export function normalizeCode(input: string): string {
  return input
    .toUpperCase()
    .split('')
    .filter((c) => CODE_ALPHABET.includes(c))
    .join('')
    .slice(0, 6);
}

export function isValidCode(code: string): boolean {
  return /^[A-Z2-9]{6}$/.test(code) && [...code].every((c) => CODE_ALPHABET.includes(c));
}

export function minPlayers(mode: Mode): number {
  return mode === 'double' ? 5 : 3;
}

export function differentCount(mode: Mode): number {
  return mode === 'double' ? 2 : 1;
}

// seconds left on the server clock (offsetMs = server time - local time)
export function secondsLeft(endsAt: string | null | undefined, offsetMs: number, now = Date.now()): number {
  if (!endsAt) return 0;
  const ms = Date.parse(endsAt) - (now + offsetMs);
  return Math.max(0, Math.ceil(ms / 1000));
}

export function phaseProgress(startedAt: string | null, endsAt: string | null, offsetMs: number, now = Date.now()): number {
  if (!startedAt || !endsAt) return 0;
  const start = Date.parse(startedAt);
  const end = Date.parse(endsAt);
  if (end <= start) return 1;
  return Math.min(1, Math.max(0, (now + offsetMs - start) / (end - start)));
}

// leaderboard with shared ranks for ties (1, 2, 2, 4)
export function rankPlayers<T extends Pick<Player, 'score' | 'name'>>(players: T[]): (T & { rank: number })[] {
  const sorted = [...players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  let lastScore = Number.NaN;
  let lastRank = 0;
  return sorted.map((p, i) => {
    const rank = p.score === lastScore ? lastRank : i + 1;
    lastScore = p.score;
    lastRank = rank;
    return { ...p, rank };
  });
}

// select/deselect a vote target, never more than `max`
export function toggleVote(current: string[], id: string, max: number): string[] {
  if (current.includes(id)) return current.filter((x) => x !== id);
  if (max === 1) return [id];
  if (current.length >= max) return [...current.slice(1), id];
  return [...current, id];
}

export function formatSeconds(s: number): string {
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}:${String(r).padStart(2, '0')}` : String(r);
}

export function inviteLink(code: string, base = window.location.origin + window.location.pathname): string {
  return `${base}#/r/${code}`;
}

export function codeFromHash(hash: string): string | null {
  const m = /^#\/r\/([A-Za-z0-9]{6})$/.exec(hash);
  return m ? m[1].toUpperCase() : null;
}
