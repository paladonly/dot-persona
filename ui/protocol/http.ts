import * as v from 'valibot';
import type { Line, Mode, Pack, Preferences, Prep, Profile, Row } from '../types';
import { type BankNote, type CliInfo, type Status, status } from './events';

export type Begin = Pick<
  Preferences,
  | 'source'
  | 'answerDepth'
  | 'book'
  | 'rag'
  | 'fastAdvisor'
  | 'codexVoice'
  | 'recall'
  | 'expert'
  | 'web'
  | 'minutes'
  | 'eagerness'
  | 'pace'
  | 'sentencePause'
  | 'fillers'
> & {
  id: string;
  mode: Mode;
  consent: boolean;
  billing: boolean;
  transcribe: boolean;
  micBilling: boolean;
};
type SavedPreferences = Partial<Preferences> & { profile?: string; interrupt?: boolean };
type SavedProfile = Profile & { id: string };
type ById = { id: string };
type Result = { ok: boolean };
type Index = { profiles: Row[]; meetings: Row[] };
type ProfileData = { profile: Profile; prep: Prep | null; pack?: Pack; research?: string };

interface Endpoints {
  status: [undefined, Status];
  cliStatus: [undefined, CliInfo];
  prefs: [{ values: SavedPreferences } | undefined, SavedPreferences];
  list: [undefined, Index];
  profile: [ById, ProfileData];
  sample: [{ kind: Pack }, { profile: Profile }];
  save: [{ p: Profile }, SavedProfile];
  forget: [ById & { group: 'profiles' | 'meetings' }, Result];
  prepare: [ById & { depth: string; mode: string; agreed: boolean }, Result];
  cancelPrep: [undefined, Result];
  history: [ById, Row & { history: Line[] }];
  remember: [ById & { history: Line[]; mode: Mode; duration: number }, ById];
  import: [{ name: string; content: string }, { text: string }];
  key: [{ key: string }, Result];
  live: [ById & { sdp: string; epoch: number }, { sdp: string; mode: Mode }];
  begin: [Begin, ById & { pair: string }];
  newPair: [ById, { pair: string }];
  bankProbe: [{ q: string; book: boolean; rag: boolean }, { hit: BankNote | null; ms: number }];
  bookCancel: [undefined, Result];
  bookForget: [undefined, Result];
}
type Operation = keyof Endpoints;
type ParametersFor<K extends Operation> = undefined extends Endpoints[K][0]
  ? [body?: Endpoints[K][0]]
  : [body: Endpoints[K][0]];

let credentials: Promise<string> | undefined;

export function localToken() {
  credentials ??= window.desktop.auth();
  return credentials;
}

export async function api<K extends Operation>(
  op: K,
  ...[body]: ParametersFor<K>
): Promise<Endpoints[K][1]> {
  const response = await fetch('/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Persona': await localToken() },
    body: JSON.stringify({ op, ...body }),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok || !payload || typeof payload !== 'object') {
    const reason =
      payload &&
      typeof payload === 'object' &&
      'error' in payload &&
      typeof payload.error === 'string'
        ? payload.error
        : undefined;
    throw Error(reason || 'Локальный сервер недоступен. Перезапустите приложение.');
  }
  if (op === 'status' && !v.is(status, payload))
    throw Error('Не удалось прочитать состояние Dot Persona. Проверьте версию приложения.');
  return payload as Endpoints[K][1];
}
