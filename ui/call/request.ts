import type { Begin } from '../protocol/http';
import type { Mode, Preferences } from '../types';

export type Consent = {
  captureConsent: boolean;
  usageConsent: boolean;
  transcribe: boolean;
  microphoneConsent: boolean;
};

export type Sources = {
  bookEnabled: boolean;
  bankAvailable: boolean;
  bookPending: boolean;
};

export function allowed(mode: Mode, consent: Consent, bookPending: boolean) {
  if (!consent.captureConsent) return false;
  if (mode === 'check') return true;
  if (bookPending || !consent.usageConsent) return false;
  return mode !== 'codex' || !consent.transcribe || consent.microphoneConsent;
}

export function buildRequest(
  id: string,
  mode: Mode,
  preferences: Preferences,
  consent: Consent,
  sources: Sources,
): Begin {
  const online = mode !== 'check';
  const transcribe = online && preferences.source === 'tab' && consent.transcribe;
  return {
    id,
    mode,
    source: preferences.source,
    answerDepth: preferences.answerDepth,
    book: online && sources.bookEnabled,
    rag: online && sources.bankAvailable && preferences.rag,
    fastAdvisor: preferences.fastAdvisor,
    codexVoice: preferences.codexVoice,
    transcribe,
    micBilling: transcribe && consent.microphoneConsent,
    recall: preferences.recall,
    expert: mode === 'live' && preferences.expert,
    web: mode === 'live' && preferences.web,
    minutes: preferences.minutes,
    consent: consent.captureConsent,
    billing: online && consent.usageConsent,
    eagerness: preferences.eagerness,
    pace: preferences.pace,
    sentencePause: preferences.sentencePause,
    fillers: preferences.fillers,
  };
}
