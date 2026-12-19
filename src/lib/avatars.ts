// avatar = "<emoji>|<gradient index>", e.g. "🦊|3"
export const AVATAR_EMOJIS = [
  '🦊', '🐼', '🐸', '🦁', '🐯', '🐨', '🐵', '🐙', '🦄', '🐧', '🦉', '🐢', '🐬', '🦋', '🐝', '🐰',
  '🐻', '🐱', '🐶', '🦖', '🐲', '🦜', '🐳', '🦩', '🐹', '🦦', '🦥', '🐮', '🐷', '🦔', '🐞', '🦀',
  '👽', '🤖', '👻', '🎃', '🌵', '🍉', '🍩', '🌮',
];

export const AVATAR_GRADIENTS: [string, string][] = [
  ['#8b5cf6', '#ec4899'],
  ['#06b6d4', '#3b82f6'],
  ['#f59e0b', '#ef4444'],
  ['#10b981', '#06b6d4'],
  ['#f43f5e', '#f97316'],
  ['#6366f1', '#22d3ee'],
  ['#84cc16', '#14b8a6'],
  ['#e879f9', '#6366f1'],
  ['#fb7185', '#facc15'],
  ['#38bdf8', '#a78bfa'],
  ['#f97316', '#db2777'],
  ['#22c55e', '#eab308'],
];

export function parseAvatar(a: string | undefined | null): { emoji: string; from: string; to: string } {
  const [emoji, idx] = (a ?? '').split('|');
  const g = AVATAR_GRADIENTS[Number(idx) % AVATAR_GRADIENTS.length] ?? AVATAR_GRADIENTS[0];
  return { emoji: emoji || '🙂', from: g[0], to: g[1] };
}

export function randomAvatar(rand: () => number = Math.random): string {
  const e = AVATAR_EMOJIS[Math.floor(rand() * AVATAR_EMOJIS.length)];
  const g = Math.floor(rand() * AVATAR_GRADIENTS.length);
  return `${e}|${g}`;
}

export function makeAvatar(emoji: string, gradient: number): string {
  return `${emoji}|${gradient % AVATAR_GRADIENTS.length}`;
}
