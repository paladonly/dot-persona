import * as v from 'valibot';

const number = v.pipe(v.number(), v.finite());
const text = v.string();
const flag = v.boolean();
const channel = v.picklist([1, 2]);
const speaker = v.picklist(['guest', 'assistant', 'me', 'note']);
const pack = v.picklist(['1c', 'python', 'open']);
const passage = v.object({ volume: number, page: number, text });

export const bankNote = v.object({
  key: text,
  title: text,
  fact: text,
  boundary: text,
  score: number,
  url: text,
  question: text,
  passages: v.optional(v.array(passage)),
});
const document = v.object({
  title: text,
  summary: text,
  syntax: v.optional(text),
  url: v.optional(text),
});
const job = v.object({ id: text, stage: text, percent: number, error: v.optional(flag) });
const book = v.object({
  state: v.picklist(['loading', 'ready', 'empty']),
  error: v.optional(text),
  volumes: v.optional(number),
  volume: v.optional(number),
  pages: v.optional(number),
  indexed: v.optional(number),
  total: v.optional(number),
  page: v.optional(number),
  step: v.optional(text),
  reused: v.optional(flag),
  check: v.optional(v.array(v.object({ volume: number, page: number }))),
});
const bank = v.object({
  state: v.picklist(['loading', 'ready', 'empty', 'error']),
  pack: v.optional(pack),
  questions: v.optional(number),
  cards: v.optional(number),
  source: v.optional(text),
  revision: v.optional(text),
  digest: v.optional(text),
});
const codex = v.object({
  state: v.picklist(['ready', 'checking', 'missing', 'signin', 'unknown', 'test']),
  version: v.optional(text),
});
export const status = v.object({
  ready: flag,
  defaultProvider: v.optional(v.picklist(['codex', 'live'])),
  platform: text,
  docs: number,
  cloud: flag,
  topics: number,
  policy: v.optional(text),
  codex: v.optional(codex),
  job: v.nullish(job),
  bank: v.optional(bank),
  book: v.nullish(book),
});

const session = { id: text, epoch: v.optional(number) };
const serverEvent = v.variant('type', [
  v.object({ type: v.literal('status'), ...status.entries }),
  v.object({ type: v.literal('bookBusy') }),
  v.object({ type: v.literal('job'), job }),
  v.object({ type: v.picklist(['expired', 'detached']), ...session }),
  v.object({
    type: v.picklist(['captureError', 'cliError', 'warning', 'micDetached']),
    ...session,
    text,
  }),
  v.object({ type: v.literal('attached'), ...session, mic: flag, device: text }),
  v.object({
    type: v.literal('level'),
    ...session,
    ch: channel,
    value: v.pipe(number, v.minValue(0), v.maxValue(1)),
  }),
  v.object({ type: v.literal('edge'), ...session, ch: channel, talking: flag }),
  v.object({ type: v.literal('cliReady'), ...session, advisor: v.nullish(text) }),
  v.object({ type: v.literal('cliAnalysis'), ...session, active: flag }),
  v.object({
    type: v.literal('cliCaption'),
    ...session,
    role: v.picklist(['user', 'assistant']),
    delta: text,
  }),
  v.object({
    type: v.literal('bankUpdate'),
    ...session,
    turn: number,
    seq: number,
    state: text,
    ms: number,
    note: v.nullish(bankNote),
    context: v.nullish(text),
  }),
  v.object({ type: v.literal('evidence'), ...session }),
  v.object({
    type: v.literal('manual'),
    ...session,
    seq: v.nullish(number),
    docs: v.array(document),
  }),
  v.object({ type: v.literal('line'), ...session, who: speaker, text }),
  v.object({
    type: v.literal('fact'),
    ...session,
    seq: number,
    item: v.object({ text, source: text }),
  }),
]);

const annotation = v.object({ type: text, title: v.optional(text), url: v.optional(text) });
const block = v.object({
  type: text,
  text: v.optional(text, ''),
  annotations: v.nullish(v.array(annotation)),
});
const responseEvent = v.variant('type', [
  v.object({
    type: v.picklist([
      'response.created',
      'response.completed',
      'response.failed',
      'response.incomplete',
      'response.cancelled',
    ]),
  }),
  v.object({ type: v.literal('response.output_text.delta'), delta: text }),
  v.object({
    type: v.literal('response.output_item.done'),
    item: v.object({ type: text, content: v.nullish(v.array(block)) }),
  }),
]);
const deltaType = v.picklist(['session.input_transcript.delta', 'session.output_transcript.delta']);
const clock = { start_ms: v.nullish(number), end_ms: v.nullish(number) };
const transcript = v.object({ type: deltaType, start_ms: number, end_ms: number, delta: text });
const liveEvent = v.variant('type', [
  v.object({
    type: v.picklist([
      'context.received',
      'session.started',
      'session.closed',
      'error',
      'session.output_audio_buffer.cleared',
      'output_audio_buffer.cleared',
      'session.context.appended',
    ]),
  }),
  v.object({
    type: v.literal('session.delegation.created'),
    delegation: v.object({ target: text, id: text }),
  }),
  v.object({ type: v.literal('response.event'), delegation_id: text, event: responseEvent }),
  v.object({
    type: v.picklist(['input_transcript.added', 'output_transcript.added']),
    item: v.object({ text }),
    ...clock,
  }),
  v.object({ type: deltaType, delta: text, ...clock }),
]);

export type Caption = v.InferOutput<typeof transcript>;
export type Status = v.InferOutput<typeof status>;
export type BankNote = v.InferOutput<typeof bankNote>;
export type LibraryInfo = v.InferOutput<typeof book>;
export type CliInfo = v.InferOutput<typeof codex>;
export type ReferenceDoc = v.InferOutput<typeof document>;
export type Speaker = v.InferOutput<typeof speaker>;
export type ServerEvent = v.InferOutput<typeof serverEvent>;
type ProviderEvent = v.InferOutput<typeof liveEvent>;
export type LiveEvent = Exclude<ProviderEvent, { delta: string } | { item: unknown }> | Caption;

function parsePacket(data: unknown): unknown {
  if (typeof data !== 'string') return;
  try {
    return JSON.parse(data);
  } catch {
    return;
  }
}

export function readServerEvent(data: unknown): ServerEvent | ArrayBuffer | undefined {
  if (data instanceof ArrayBuffer) return data;
  const result = v.safeParse(serverEvent, parsePacket(data));
  return result.success ? result.output : undefined;
}

export function readLiveEvent(data: unknown, native: boolean): LiveEvent | undefined {
  const result = v.safeParse(liveEvent, parsePacket(data));
  if (!result.success) return;
  const message = result.output;
  if ('item' in message) {
    if (!native || !message.item.text) return;
    const start = message.start_ms ?? performance.now();
    return {
      type:
        message.type === 'input_transcript.added'
          ? 'session.input_transcript.delta'
          : 'session.output_transcript.delta',
      start_ms: start,
      end_ms: message.end_ms ?? start,
      delta: message.item.text,
    };
  }
  if ('delta' in message) {
    const start = message.start_ms ?? performance.now();
    return { ...message, start_ms: start, end_ms: message.end_ms ?? start };
  }
  return message;
}
