import { useEffect, useRef, useState } from 'react';
import { Chip } from './ui';
import { useI18n } from '../lib/i18n';
import { CATEGORIES, type Mode, type Settings } from '../lib/types';

function Slider({ label, value, min, max, step, unit, onChange, disabled }: {
  label: string; value: number; min: number; max: number; step: number; unit?: string;
  onChange: (v: number) => void; disabled?: boolean;
}) {
  return (
    <label className="block">
      <div className="mb-1 flex justify-between text-sm">
        <span className="text-white/70">{label}</span>
        <span className="font-bold tabular-nums">{value}{unit}</span>
      </div>
      <input
        type="range" min={min} max={max} step={step} value={value} disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-fuchsia-500 disabled:opacity-60"
      />
    </label>
  );
}

const MODE_ICONS: Record<Mode, string> = { classic: '🎭', double: '👯', expert: '🧠' };

// owner edits, everyone else sees the same panel read-only.
// changes are sent to the server shortly after the owner stops touching them.
export function SettingsPanel({ settings, editable, onSave }: {
  settings: Settings; editable: boolean; onSave: (s: Settings) => void;
}) {
  const { d } = useI18n();
  const [s, setS] = useState(settings);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);

  useEffect(() => {
    if (!dirty.current) setS(settings);
  }, [settings]);

  function update(patch: Partial<Settings>) {
    if (!editable) return;
    const next = { ...s, ...patch };
    setS(next);
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      dirty.current = false;
      onSave(next);
    }, 450);
  }

  return (
    <div className="space-y-5">
      <div>
        <div className="mb-2 text-sm text-white/70">{d.mode}</div>
        <div className="grid grid-cols-3 gap-2">
          {(['classic', 'double', 'expert'] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              disabled={!editable}
              onClick={() => update({ mode: m })}
              className={`rounded-2xl border p-2.5 text-center transition disabled:cursor-default ${
                s.mode === m ? 'border-fuchsia-400 bg-fuchsia-500/20' : 'border-white/10 bg-white/5 hover:bg-white/10'
              }`}
            >
              <div className="text-2xl">{MODE_ICONS[m]}</div>
              <div className="text-sm font-extrabold">{d.modes[m].name}</div>
              <div className="mt-0.5 text-[11px] leading-tight text-white/55">{d.modes[m].desc}</div>
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Slider label={d.rounds} value={s.rounds} min={1} max={20} step={1} onChange={(v) => update({ rounds: v })} disabled={!editable} />
        <Slider label={d.maxPlayers} value={s.max_players} min={3} max={15} step={1} onChange={(v) => update({ max_players: v })} disabled={!editable} />
        <Slider label={d.answerTime} value={s.answer_time} min={15} max={180} step={5} unit={d.sec} onChange={(v) => update({ answer_time: v })} disabled={!editable} />
        <Slider label={d.discussionTime} value={s.discussion_time} min={20} max={300} step={10} unit={d.sec} onChange={(v) => update({ discussion_time: v })} disabled={!editable} />
        <Slider label={d.voteTime} value={s.vote_time} min={15} max={120} step={5} unit={d.sec} onChange={(v) => update({ vote_time: v })} disabled={!editable} />
        <label className="flex items-center justify-between gap-3 rounded-2xl bg-white/5 px-3 py-2">
          <span className="text-sm text-white/70">{d.anonymousAnswers}</span>
          <input
            type="checkbox" checked={s.anonymous_answers} disabled={!editable}
            onChange={(e) => update({ anonymous_answers: e.target.checked })}
            className="h-5 w-5 accent-fuchsia-500"
          />
        </label>
      </div>

      <div>
        <div className="mb-2 text-sm text-white/70">{d.categories}</div>
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((c) => {
            const on = s.categories.includes(c);
            return (
              <Chip
                key={c}
                active={on}
                disabled={!editable}
                onClick={() => {
                  const next = on ? s.categories.filter((x) => x !== c) : [...s.categories, c];
                  if (next.length) update({ categories: next });
                }}
              >
                {d.cats[c]}
              </Chip>
            );
          })}
        </div>
      </div>
    </div>
  );
}
