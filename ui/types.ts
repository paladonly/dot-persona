import type { BankNote, Speaker } from './protocol/events';

export type { BankNote, LibraryInfo, Status } from './protocol/events';
export type FileData = { name: string; text: string; bio: boolean };
export type Pack = 'open' | 'python' | '1c';
export const packNames: Record<Pack, string> = {
  open: 'Свой профиль',
  python: 'Python',
  '1c': '1С',
};
export type Profile = {
  id?: string;
  name: string;
  role: string;
  bio: string;
  instructions: string;
  style: string;
  meeting: string;
  files: FileData[];
  updated?: string;
  library?: Pack | 'auto';
  publicTopic?: string;
};
export type Row = {
  id: string;
  name: string;
  role: string;
  updated: string;
  owner: string;
  duration: number;
  title: string;
  mode: string;
};
export type Prep = {
  updated: string;
  depth: string;
  mode: string;
  docs: Record<string, string>;
  topics: string[];
  sources: string[];
  rounds: { question: string; answer: string; challenge: string; review: string; ref?: string }[];
  done: boolean;
};
export type Retrieval = { note: BankNote; ms: number; sent: boolean };
export type Tip = {
  title: string;
  cue: string;
  points: string[];
  links: { title: string; url: string }[];
  docs: { title: string; summary: string; syntax: string }[];
  kind: string;
};
export type Line = {
  who: Speaker;
  text: string;
  time: string;
  tip?: Tip;
  ms?: number;
  turn?: number;
  draft?: boolean;
  start?: number;
  end?: number;
};
export type Mode = 'check' | 'live' | 'codex';
export type Stage = 'ready' | 'pairing' | 'connecting' | 'listening' | 'paused' | 'ended';
export type Preferences = {
  glass: number;
  answerDepth: 'brief' | 'interview' | 'deep';
  book: boolean;
  source: 'windows' | 'tab';
  rag: boolean;
  fastAdvisor: boolean;
  codexVoice: 'auto' | 'gpt-live-1.2';
  provider: 'codex' | 'live';
  overlayScale: number;
  overlayOpacity: number;
  compact: boolean;
  quietOverlay: boolean;
  volume: number;
  mute: boolean;
  recall: boolean;
  expert: boolean;
  web: boolean;
  minutes: number;
  keys: boolean;
  device: string;
  eagerness: string;
  pace: 'fast' | 'natural' | 'slow';
  sentencePause: 'short' | 'medium' | 'long';
  fillers: 'off' | 'light' | 'casual';
};
export const defaults: Preferences = {
  glass: 0.72,
  answerDepth: 'interview',
  book: true,
  source: 'tab',
  rag: true,
  fastAdvisor: true,
  codexVoice: 'gpt-live-1.2',
  provider: 'codex',
  overlayScale: 16,
  overlayOpacity: 0.9,
  compact: false,
  quietOverlay: false,
  volume: 0.66,
  mute: false,
  recall: true,
  expert: false,
  web: false,
  minutes: 15,
  keys: true,
  device: '',
  eagerness: 'medium',
  pace: 'slow',
  sentencePause: 'medium',
  fillers: 'casual',
};

export function speechPrefs(saved: Partial<Preferences>) {
  const legacy = saved.sentencePause === undefined && saved.fillers === undefined;
  const pace =
    saved.pace === 'natural' || (!legacy && saved.pace === 'fast') ? saved.pace : defaults.pace;
  const sentencePause =
    saved.sentencePause === 'short' || saved.sentencePause === 'long'
      ? saved.sentencePause
      : defaults.sentencePause;
  const fillers =
    saved.fillers === 'off' || saved.fillers === 'light' ? saved.fillers : defaults.fillers;
  return { pace, sentencePause, fillers };
}
export type Meter = [number, number, number];
export type View = {
  reference?: BankNote;
  hasMic: boolean;
  transcribing: boolean;
  talking: boolean;
  context: string;
  stage: Stage;
  mode: Mode;
  lines: Line[];
  thinking: boolean;
  seconds: number;
  meters: Meter;
  prefs: Preferences;
  name: string;
  error: string;
};
export const blank = (): Profile => ({
  name: '',
  role: '',
  bio: '',
  instructions: '',
  style: 'Как в разговоре с коллегой, на русском языке.',
  meeting: '',
  files: [],
  library: 'auto',
  publicTopic: '',
});
export function clock(n: number) {
  return [Math.floor(n / 3600), Math.floor((n % 3600) / 60), n % 60]
    .map((x) => String(x).padStart(2, '0'))
    .join(':');
}
export function now() {
  return new Date().toLocaleTimeString('ru-RU', { hour12: false });
}
export function date(t: string) {
  return new Date(t).toLocaleString('ru-RU', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
export const active = (stage: Stage) => !['ready', 'ended'].includes(stage);
export const phase: Record<Stage, string> = {
  ready: 'Готов к запуску',
  pairing: 'Выбор вкладки',
  connecting: 'Подключение',
  listening: 'Слушаю',
  paused: 'Пауза',
  ended: 'Завершено',
};
export const labels: Record<Speaker, string> = {
  guest: 'Собеседник',
  me: 'Вы',
  assistant: 'Dot Persona',
  note: 'Заметка',
};
export const modes: Record<Mode, string> = {
  codex: 'Codex Live',
  live: 'OpenAI API',
  check: 'Проверка звука',
};
declare global {
  interface Window {
    desktop: {
      systemAudio?: boolean;
      glass?(amount: number): void;
      pickBooks?(): Promise<boolean>;
      help(): Promise<void>;
      auth(): Promise<string>;
      visit(url: string): Promise<void>;
      keys(flag: boolean, live?: boolean): Promise<string[]>;
      overlay(show: boolean): Promise<void>;
      push(s: View): void;
      pushLevels?(levels: Meter): void;
      onLevels?(callback: (levels: Meter) => void): () => void;
      onAction(f: (cmd: string) => void): () => void;
      exportDocs(docs: Record<string, string>): Promise<string>;
      command(cmd: string, val?: number | boolean): void;
      onState(f: (view: View) => void): () => void;
    };
  }
}
