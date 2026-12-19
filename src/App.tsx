import { useCallback, useEffect, useState } from 'react';
import { ensureSession, isConfigured } from './lib/supabase';
import { useI18n } from './lib/i18n';
import { store } from './lib/storage';
import { codeFromHash } from './lib/game';
import { api, GameError, type ErrorCode } from './lib/api';
import { Home, type Profile } from './screens/Home';
import { Room } from './screens/Room';
import { Button, Card } from './components/ui';
import { TopControls } from './components/TopControls';

export default function App() {
  return (
    <div className="relative min-h-dvh overflow-x-hidden">
      <Backdrop />
      <div className="relative z-10">{isConfigured ? <Main /> : <SetupMissing />}</div>
    </div>
  );
}

function Backdrop() {
  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden>
      <div className="blob absolute -top-32 -start-24 h-96 w-96 rounded-full bg-violet-600/30 blur-3xl" />
      <div className="blob absolute top-1/3 -end-32 h-[28rem] w-[28rem] rounded-full bg-fuchsia-600/20 blur-3xl [animation-delay:-6s]" />
      <div className="blob absolute -bottom-40 start-1/4 h-96 w-96 rounded-full bg-orange-500/15 blur-3xl [animation-delay:-12s]" />
    </div>
  );
}

function SetupMissing() {
  const { d } = useI18n();
  return (
    <div className="mx-auto grid min-h-dvh max-w-lg place-items-center p-6">
      <Card className="p-6 text-center">
        <div className="mb-3 text-5xl">🛠️</div>
        <h1 className="mb-2 text-2xl font-black">{d.setupTitle}</h1>
        <p className="text-white/70">{d.setupBody}</p>
      </Card>
    </div>
  );
}

function Main() {
  const { d } = useI18n();
  const [me, setMe] = useState<string | null>(null);
  const [authError, setAuthError] = useState(false);
  const [hash, setHash] = useState(window.location.hash);
  const [profile, setProfile] = useState<Profile | null>(() => store.get<Profile | null>('profile', null));

  const connect = useCallback(() => {
    setAuthError(false);
    ensureSession().then(setMe).catch(() => setAuthError(true));
  }, []);
  useEffect(connect, [connect]);

  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const code = codeFromHash(hash);
  const goHome = useCallback(() => {
    store.remove('lastRoom');
    window.location.hash = '';
  }, []);

  if (authError) {
    return (
      <Centered>
        <div className="mb-3 text-5xl">🔌</div>
        <p className="mb-4 font-bold">{d.errors.NOT_AUTHENTICATED}</p>
        <Button onClick={connect}>↻</Button>
      </Centered>
    );
  }
  if (!me) return <Centered><Spinner label={d.connecting} /></Centered>;

  if (code && profile) {
    return <RoomGate key={code} code={code} me={me} profile={profile} onExit={goHome} />;
  }
  return (
    <Home
      initialCode={code ?? ''}
      onEnter={(p, roomCode) => {
        setProfile(p);
        store.set('profile', p);
        window.location.hash = `#/r/${roomCode}`;
      }}
    />
  );
}

// joins (or re-joins after a refresh / lost connection) and then shows the room
function RoomGate({ code, me, profile, onExit }: { code: string; me: string; profile: Profile; onExit: () => void }) {
  const { d } = useI18n();
  const [roomId, setRoomId] = useState<string | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);

  useEffect(() => {
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout>;
    const attempt = () => {
      api.joinRoom(code, profile.name, profile.avatar)
        .then((r) => { if (!cancelled) { setRoomId(r.room_id); store.set('lastRoom', r.code); } })
        .catch((e) => {
          if (cancelled) return;
          const c = e instanceof GameError ? e.code : 'UNKNOWN';
          if (c === 'NETWORK' || c === 'UNKNOWN') retry = setTimeout(attempt, 2500);
          setError(c);
        });
    };
    attempt();
    return () => { cancelled = true; clearTimeout(retry); };
  }, [code, profile.name, profile.avatar]);

  if (roomId) return <Room roomId={roomId} me={me} onExit={onExit} />;
  if (error && error !== 'NETWORK' && error !== 'UNKNOWN') {
    return (
      <Centered>
        <div className="mb-3 text-5xl">{error === 'KICKED' ? '🚪' : '🔍'}</div>
        <p className="mb-5 text-lg font-bold">{d.errors[error]}</p>
        <Button onClick={onExit}>{d.goHome}</Button>
      </Centered>
    );
  }
  return <Centered><Spinner label={error ? d.errors.NETWORK : d.connecting} /></Centered>;
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh">
      <div className="flex justify-end p-3"><TopControls /></div>
      <div className="mx-auto grid max-w-md place-items-center p-6 pt-[18vh] text-center">{children}</div>
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 text-white/70">
      <span className="h-10 w-10 animate-spin rounded-full border-4 border-white/20 border-t-fuchsia-400" />
      {label && <span className="text-sm">{label}</span>}
    </div>
  );
}
