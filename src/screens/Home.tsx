import { useState } from 'react';
import { motion } from 'framer-motion';
import { Avatar } from '../components/Avatar';
import { Button, Card, Modal, useToast } from '../components/ui';
import { TopControls } from '../components/TopControls';
import { useI18n } from '../lib/i18n';
import { AVATAR_EMOJIS, AVATAR_GRADIENTS, makeAvatar, parseAvatar, randomAvatar } from '../lib/avatars';
import { isValidCode, normalizeCode } from '../lib/game';
import { api, GameError } from '../lib/api';
import { store } from '../lib/storage';
import { play } from '../lib/sound';

export interface Profile { name: string; avatar: string }

export function Home({ initialCode, onEnter }: { initialCode: string; onEnter: (p: Profile, code: string) => void }) {
  const { d } = useI18n();
  const toast = useToast();
  const saved = store.get<Profile | null>('profile', null);
  const [name, setName] = useState(saved?.name ?? '');
  const [avatar, setAvatar] = useState(saved?.avatar ?? randomAvatar());
  const [code, setCode] = useState(normalizeCode(initialCode));
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [howOpen, setHowOpen] = useState(false);

  const cleanName = name.trim().replace(/\s+/g, ' ');
  const nameOk = cleanName.length >= 1 && cleanName.length <= 20;
  const lastRoom = store.get<string | null>('lastRoom', null);

  async function create() {
    if (!nameOk) return toast(d.errors.INVALID_NAME, 'error');
    setBusy('create');
    try {
      const r = await api.createRoom(cleanName, avatar);
      play('join');
      onEnter({ name: cleanName, avatar }, r.code);
    } catch (e) {
      toast(d.errors[e instanceof GameError ? e.code : 'UNKNOWN'], 'error');
    } finally {
      setBusy(null);
    }
  }

  function join(c = code) {
    if (!nameOk) return toast(d.errors.INVALID_NAME, 'error');
    if (!isValidCode(c)) return toast(d.errors.ROOM_NOT_FOUND, 'error');
    setBusy('join');
    play('join');
    onEnter({ name: cleanName, avatar }, c);
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-4 pb-10">
      <div className="flex justify-end py-3"><TopControls /></div>

      <motion.div initial={{ y: -20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="mb-6 mt-4 text-center">
        <motion.div
          className="mx-auto mb-3 grid h-24 w-24 place-items-center rounded-[2rem] bg-gradient-to-br from-violet-500 via-fuchsia-500 to-orange-400 text-5xl shadow-2xl shadow-fuchsia-500/30"
          animate={{ rotate: [0, -6, 6, 0] }}
          transition={{ repeat: Infinity, duration: 4, ease: 'easeInOut' }}
        >
          🕵️
        </motion.div>
        <h1 className="text-gradient text-4xl font-black">{d.appName}</h1>
        <p className="mt-1 text-white/60">{d.tagline}</p>
      </motion.div>

      <Card className="p-5">
        <div className="mb-4 flex items-center gap-4">
          <button type="button" onClick={() => setPickerOpen(true)} className="relative" aria-label={d.chooseAvatar}>
            <Avatar avatar={avatar} size={72} />
            <span className="absolute -bottom-1 -end-1 grid h-7 w-7 place-items-center rounded-full bg-white text-sm text-black shadow">✎</span>
          </button>
          <label className="flex-1">
            <span className="mb-1 block text-sm text-white/60">{d.yourName}</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value.slice(0, 20))}
              placeholder={d.namePlaceholder}
              dir="auto"
              maxLength={20}
              className="h-12 w-full rounded-2xl border border-white/10 bg-black/25 px-4 text-lg font-bold outline-none focus:border-fuchsia-400"
            />
          </label>
        </div>

        <Button size="lg" className="w-full" onClick={create} loading={busy === 'create'} disabled={!nameOk}>
          ✨ {d.createRoom}
        </Button>

        <div className="my-4 flex items-center gap-3 text-xs text-white/40">
          <div className="h-px flex-1 bg-white/10" />{d.orJoin}<div className="h-px flex-1 bg-white/10" />
        </div>

        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); join(); }}>
          <input
            value={code}
            onChange={(e) => setCode(normalizeCode(e.target.value))}
            placeholder="ABC123"
            aria-label={d.roomCode}
            dir="ltr"
            autoCapitalize="characters"
            autoComplete="off"
            className="h-12 min-w-0 flex-1 rounded-2xl border border-white/10 bg-black/25 px-4 text-center font-mono text-xl font-black tracking-[0.4em] outline-none focus:border-fuchsia-400"
          />
          <Button type="submit" variant="secondary" disabled={!isValidCode(code) || !nameOk} loading={busy === 'join'}>
            {d.joinRoom}
          </Button>
        </form>

        {lastRoom && !initialCode && (
          <button type="button" onClick={() => join(lastRoom)} className="mt-3 w-full text-center text-sm text-fuchsia-300 hover:underline">
            ↩ {d.joinRoom} {lastRoom}
          </button>
        )}
      </Card>

      <button type="button" onClick={() => setHowOpen(true)} className="mx-auto mt-5 text-sm font-bold text-white/60 hover:text-white">
        ❓ {d.howToPlay}
      </button>

      <Modal open={howOpen} onClose={() => setHowOpen(false)} title={d.howToPlay}>
        <ol className="space-y-3">
          {d.howSteps.map((s, i) => (
            <li key={i} className="flex gap-3">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-fuchsia-500/30 text-sm font-black">{i + 1}</span>
              <span className="text-white/80">{s}</span>
            </li>
          ))}
        </ol>
      </Modal>

      <AvatarPicker open={pickerOpen} value={avatar} onClose={() => setPickerOpen(false)} onChange={setAvatar} />
    </div>
  );
}

function AvatarPicker({ open, value, onClose, onChange }: {
  open: boolean; value: string; onClose: () => void; onChange: (a: string) => void;
}) {
  const { d } = useI18n();
  const [emoji, grad] = value.split('|');
  const g = Number(grad) || 0;
  return (
    <Modal open={open} onClose={onClose} title={d.chooseAvatar}>
      <div className="mb-4 flex items-center justify-center gap-4">
        <Avatar avatar={value} size={84} />
        <Button variant="secondary" size="sm" onClick={() => onChange(randomAvatar())}>🎲 {d.shuffle}</Button>
      </div>
      <div className="mb-4 flex flex-wrap justify-center gap-2">
        {AVATAR_GRADIENTS.map((c, i) => (
          <button
            key={i}
            type="button"
            onClick={() => onChange(makeAvatar(emoji, i))}
            className={`h-8 w-8 rounded-full ${i === g ? 'ring-2 ring-white ring-offset-2 ring-offset-[#16132e]' : ''}`}
            style={{ background: `linear-gradient(135deg, ${c[0]}, ${c[1]})` }}
            aria-label={`color ${i + 1}`}
          />
        ))}
      </div>
      <div className="grid grid-cols-8 gap-1.5">
        {AVATAR_EMOJIS.map((e) => (
          <button
            key={e}
            type="button"
            onClick={() => onChange(makeAvatar(e, g))}
            className={`grid aspect-square place-items-center rounded-xl text-2xl transition hover:bg-white/10 ${parseAvatar(value).emoji === e ? 'bg-white/15' : ''}`}
          >
            {e}
          </button>
        ))}
      </div>
      <Button className="mt-4 w-full" onClick={onClose}>✓</Button>
    </Modal>
  );
}
