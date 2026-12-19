import { useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import type { PhaseProps } from '../screens/Room';
import { useI18n } from '../lib/i18n';
import { api } from '../lib/api';
import { inviteLink, minPlayers } from '../lib/game';
import { Button, Card, ConfirmModal, useToast } from '../components/ui';
import { PlayerCard } from '../components/PlayerCard';
import { SettingsPanel } from '../components/SettingsPanel';

export function Lobby({ data, roomId, me, isOwner, run, isOnline }: PhaseProps) {
  const { d, t } = useI18n();
  const toast = useToast();
  const [kickTarget, setKickTarget] = useState<{ id: string; name: string } | null>(null);
  const [starting, setStarting] = useState(false);
  const { room, players } = data.state!;
  const need = minPlayers(room.settings.mode);
  const enough = players.length >= need;
  const link = inviteLink(room.code);

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); toast(d.copied); } catch { /* no clipboard */ }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
      <div className="space-y-4">
        <Card className="p-5 text-center">
          <div className="text-sm text-white/60">{d.shareCode}</div>
          <div className="text-gradient my-2 font-mono text-5xl font-black tracking-[0.25em]" dir="ltr">{room.code}</div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => copy(room.code)}>📋 {d.copyCode}</Button>
            <Button size="sm" variant="secondary" onClick={() => copy(link)}>🔗 {d.copyLink}</Button>
            {typeof navigator.share === 'function' && (
              <Button size="sm" variant="secondary" onClick={() => navigator.share({ title: d.appName, url: link }).catch(() => {})}>
                📤 {d.share}
              </Button>
            )}
          </div>
        </Card>

        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-extrabold">{d.players}</h2>
            <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-sm font-bold tabular-nums">{players.length}/{room.settings.max_players}</span>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
            <AnimatePresence>
              {players.map((p) => (
                <PlayerCard
                  key={p.user_id}
                  player={p}
                  isOwner={p.user_id === room.owner_id}
                  isMe={p.user_id === me}
                  online={isOnline(p)}
                  onKick={isOwner && p.user_id !== me ? () => setKickTarget({ id: p.user_id, name: p.name }) : undefined}
                />
              ))}
            </AnimatePresence>
          </div>
        </Card>

        <div className="sticky bottom-3 z-20">
          {isOwner ? (
            <Button
              size="lg" className="w-full" disabled={!enough} loading={starting}
              onClick={async () => { setStarting(true); await run(() => api.startGame(roomId)); setStarting(false); }}
            >
              {enough ? `🚀 ${d.startGame}` : t(d.needPlayers, { n: need })}
            </Button>
          ) : (
            <div className="rounded-2xl bg-white/5 p-4 text-center font-bold text-white/70 backdrop-blur">
              <span className="me-2 inline-block animate-bounce">⏳</span>{d.waitingHost}
              {!enough && <div className="mt-1 text-sm font-normal text-white/50">{t(d.needPlayers, { n: need })}</div>}
            </div>
          )}
        </div>
      </div>

      <Card className="h-fit p-4">
        <h2 className="mb-4 text-lg font-extrabold">⚙️ {d.settings}</h2>
        <SettingsPanel
          settings={room.settings}
          editable={isOwner}
          onSave={(s) => void run(() => api.updateSettings(roomId, s))}
        />
      </Card>

      <ConfirmModal
        open={!!kickTarget}
        text={kickTarget ? t(d.kickConfirm, { name: kickTarget.name }) : ''}
        confirmLabel={d.kick}
        cancelLabel={d.cancel}
        danger
        onConfirm={() => kickTarget && void run(() => api.kick(roomId, kickTarget.id))}
        onClose={() => setKickTarget(null)}
      />
    </div>
  );
}
