import { describe, expect, it } from 'vitest';
import {
  codeFromHash, differentCount, formatSeconds, isValidCode, minPlayers, normalizeCode,
  phaseProgress, rankPlayers, secondsLeft, toggleVote,
} from '../src/lib/game';
import { parseAvatar, randomAvatar, AVATAR_EMOJIS } from '../src/lib/avatars';
import { format, dicts } from '../src/lib/i18n';
import { ERROR_CODES, toErrorCode } from '../src/lib/api';
import questions from '../supabase/questions/questions.json';

describe('room codes', () => {
  it('normalizes what people type', () => {
    expect(normalizeCode(' ab-c d23 ')).toBe('ABCD23');
    expect(normalizeCode('abcdefghij')).toBe('ABCDEF');
    expect(normalizeCode('o0i1')).toBe(''); // never used in codes
  });
  it('validates codes', () => {
    expect(isValidCode('ABC234')).toBe(true);
    expect(isValidCode('ABC23')).toBe(false);
    expect(isValidCode('ABC1O0')).toBe(false);
  });
  it('reads the invite link', () => {
    expect(codeFromHash('#/r/abc234')).toBe('ABC234');
    expect(codeFromHash('#/x/abc234')).toBeNull();
  });
});

describe('modes', () => {
  it('needs 5 players and 2 votes in double trouble', () => {
    expect(minPlayers('double')).toBe(5);
    expect(minPlayers('classic')).toBe(3);
    expect(differentCount('double')).toBe(2);
    expect(differentCount('expert')).toBe(1);
  });
});

describe('timer', () => {
  const now = Date.parse('2026-12-19T10:00:00Z');
  it('uses the server clock offset', () => {
    const ends = '2026-12-19T10:00:30Z';
    expect(secondsLeft(ends, 0, now)).toBe(30);
    expect(secondsLeft(ends, 10_000, now)).toBe(20); // server is 10s ahead
    expect(secondsLeft(ends, 40_000, now)).toBe(0);
    expect(secondsLeft(null, 0, now)).toBe(0);
  });
  it('reports progress between 0 and 1', () => {
    expect(phaseProgress('2026-12-19T09:59:50Z', '2026-12-19T10:00:10Z', 0, now)).toBeCloseTo(0.5);
    expect(phaseProgress('2026-12-19T09:59:00Z', '2026-12-19T09:59:10Z', 0, now)).toBe(1);
  });
  it('formats seconds', () => {
    expect(formatSeconds(9)).toBe('9');
    expect(formatSeconds(90)).toBe('1:30');
  });
});

describe('leaderboard and votes', () => {
  it('shares ranks on ties', () => {
    const r = rankPlayers([
      { name: 'b', score: 4 }, { name: 'a', score: 4 }, { name: 'c', score: 9 }, { name: 'd', score: 1 },
    ]);
    expect(r.map((p) => [p.name, p.rank])).toEqual([['c', 1], ['a', 2], ['b', 2], ['d', 4]]);
  });
  it('keeps at most k vote targets', () => {
    expect(toggleVote([], 'a', 1)).toEqual(['a']);
    expect(toggleVote(['a'], 'b', 1)).toEqual(['b']);
    expect(toggleVote(['a'], 'a', 1)).toEqual([]);
    expect(toggleVote(['a', 'b'], 'c', 2)).toEqual(['b', 'c']);
    expect(toggleVote(['a'], 'c', 2)).toEqual(['a', 'c']);
  });
});

describe('avatars', () => {
  it('round-trips', () => {
    const a = randomAvatar(() => 0.5);
    expect(a).toMatch(/\|\d+$/);
    expect(AVATAR_EMOJIS).toContain(parseAvatar(a).emoji);
    expect(parseAvatar('garbage').from).toMatch(/^#/);
  });
});

describe('translations', () => {
  it('formats placeholders', () => {
    expect(format('Round {n} of {total}', { n: 2, total: 5 })).toBe('Round 2 of 5');
  });
  it('Arabic and English have the same keys', () => {
    const keys = (o: object, p = ''): string[] =>
      Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
    expect(keys(dicts.ar).sort()).toEqual(keys(dicts.en).sort());
    expect(dicts.ar.howSteps.length).toBe(dicts.en.howSteps.length);
  });
  it('every server error has a message in both languages', () => {
    for (const c of ERROR_CODES) {
      expect(dicts.ar.errors[c]).toBeTruthy();
      expect(dicts.en.errors[c]).toBeTruthy();
    }
    expect(toErrorCode('ERROR: ALREADY_VOTED')).toBe('ALREADY_VOTED');
    expect(toErrorCode('Failed to fetch')).toBe('NETWORK');
  });
});

describe('question database', () => {
  const cats = ['food', 'movies', 'games', 'daily', 'travel', 'animals', 'tech', 'funny'] as const;
  const all = cats.flatMap((c) => (questions as unknown as Record<string, [number, string, string, string, string][]>)[c]);
  it('has at least 200 pairs across all 8 categories', () => {
    expect(all.length).toBeGreaterThanOrEqual(200);
    for (const c of cats) expect((questions as unknown as Record<string, unknown[]>)[c].length).toBeGreaterThanOrEqual(25);
  });
  it('every pair is complete and the two questions differ', () => {
    for (const [expert, nAr, dAr, nEn, dEn] of all) {
      expect([0, 1]).toContain(expert);
      for (const s of [nAr, dAr, nEn, dEn]) expect(s.trim().length).toBeGreaterThan(5);
      expect(nAr).not.toBe(dAr);
      expect(nEn).not.toBe(dEn);
      expect(/[\u0600-\u06FF]/.test(nAr) && /[\u0600-\u06FF]/.test(dAr)).toBe(true);
    }
  });
  it('has expert pairs in every category', () => {
    for (const c of cats) {
      const rows = (questions as unknown as Record<string, [number][]>)[c];
      expect(rows.filter((r) => r[0] === 1).length).toBeGreaterThanOrEqual(5);
    }
  });
});
