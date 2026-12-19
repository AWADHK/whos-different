// all sounds are made with the Web Audio API, so there are no audio files to load
import { useSyncExternalStore } from 'react';
import { store } from './storage';

type SoundName = 'click' | 'join' | 'tick' | 'phase' | 'submit' | 'drum' | 'reveal' | 'win' | 'lose' | 'chat' | 'error';

let ctx: AudioContext | null = null;
let muted = store.get('muted', false);
const listeners = new Set<() => void>();

function audio(): AudioContext | null {
  if (muted) return null;
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', vol = 0.15, slideTo?: number) {
  const a = audio();
  if (!a) return;
  const t0 = a.currentTime + start;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(a.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noise(start: number, dur: number, vol = 0.12) {
  const a = audio();
  if (!a) return;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource();
  const gain = a.createGain();
  const filter = a.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 900;
  src.buffer = buf;
  gain.gain.value = vol;
  src.connect(filter).connect(gain).connect(a.destination);
  src.start(a.currentTime + start);
}

export function play(name: SoundName) {
  if (muted) return;
  switch (name) {
    case 'click': tone(660, 0, 0.06, 'triangle', 0.08); break;
    case 'join': tone(523, 0, 0.1, 'sine'); tone(784, 0.08, 0.14, 'sine'); break;
    case 'tick': tone(1000, 0, 0.05, 'square', 0.05); break;
    case 'phase': tone(392, 0, 0.12, 'triangle', 0.12, 523); tone(659, 0.1, 0.18, 'triangle', 0.1); break;
    case 'submit': tone(587, 0, 0.08, 'sine'); tone(880, 0.07, 0.16, 'sine'); break;
    case 'chat': tone(880, 0, 0.05, 'sine', 0.06); break;
    case 'error': tone(220, 0, 0.18, 'sawtooth', 0.08, 160); break;
    case 'drum':
      for (let i = 0; i < 14; i++) noise(i * 0.12, 0.1, 0.05 + i * 0.008);
      break;
    case 'reveal':
      noise(0, 0.35, 0.25);
      tone(196, 0, 0.5, 'sawtooth', 0.12, 98);
      tone(784, 0.05, 0.4, 'triangle', 0.1);
      break;
    case 'win':
      [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.22, 'triangle', 0.12));
      break;
    case 'lose':
      [392, 349, 311].forEach((f, i) => tone(f, i * 0.16, 0.25, 'sine', 0.1));
      break;
  }
}

export function setMuted(v: boolean) {
  muted = v;
  store.set('muted', v);
  listeners.forEach((l) => l());
}

export function useMuted(): [boolean, (v: boolean) => void] {
  const v = useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    () => muted,
  );
  return [v, setMuted];
}
