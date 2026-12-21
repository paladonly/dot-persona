const test = require('node:test');
const assert = require('node:assert/strict');
const { compile } = require('./renderer.cjs');

const renderer = compile('state', 'call/request', 'types');
const agreement = {
  captureConsent: true,
  usageConsent: true,
  transcribe: false,
  microphoneConsent: false,
};
const sources = { bookEnabled: true, bankAvailable: true, bookPending: false };

function mockSession(respond = () => ({ id: 'one', pair: '' })) {
  const commands = [];
  const { model } = renderer({
    window: {
      desktop: {
        keys: async () => [],
        auth: async () => 'synthetic',
        push: () => undefined,
        overlay: async () => undefined,
      },
      setTimeout,
      clearTimeout,
    },
    fetch: async (_url, request) => ({
      ok: true,
      json: async () => respond(JSON.parse(request.body)),
    }),
  });
  model.prefs.source = 'windows';
  model.profile.id = 'example';
  model.socket.connected = true;
  model.socket.send = (command) => commands.push(command);
  Object.assign(model.call, agreement);
  return { model, commands, call: model.call };
}

test('A check needs permission but cannot open paid audio sources', () => {
  const { allowed, buildRequest, defaults } = renderer();
  const consent = { ...agreement, transcribe: true, microphoneConsent: true, usageConsent: false };
  for (const mode of ['live', 'codex', 'check']) {
    assert(!allowed(mode, { ...consent, captureConsent: false }, false));
    assert.equal(allowed(mode, consent, true), mode === 'check');
    assert.equal(allowed(mode, consent, false), mode === 'check');
  }
  const check = buildRequest('test', 'check', defaults, consent, sources);
  for (const key of ['book', 'rag', 'transcribe', 'billing', 'micBilling', 'web', 'expert'])
    assert.equal(check[key], false, key);
});

test('Windows never requests a microphone, Codex tab transcription needs separate consent', () => {
  const { allowed, buildRequest, defaults } = renderer();
  const transcribing = { ...agreement, transcribe: true };
  assert(!allowed('codex', transcribing, false));
  assert(allowed('live', transcribing, false));
  const consent = { ...transcribing, microphoneConsent: true };
  assert(allowed('codex', consent, false));
  const request = (source) =>
    buildRequest('example', 'codex', { ...defaults, source }, consent, sources);
  assert(request('tab').transcribe && request('tab').micBilling);
  assert(!request('windows').transcribe && !request('windows').micBilling);
});

test('Stopping during a pending start closes the late session without opening audio', async () => {
  const { call, commands } = mockSession();
  const pending = call.begin('check');
  call.finish();
  await pending;
  assert.equal(call.stage, 'ready');
  assert.equal(call.pending, false);
  assert.deepEqual(
    commands.map(({ op }) => op),
    ['end'],
  );
  assert(!call.canStart('check'));
});

test('A paused Windows call ignores queued audio, late captions and duplicate hotkeys', async () => {
  const { call, commands } = mockSession();
  await call.begin('check');
  const attached = { type: 'attached', id: 'one', mic: false, device: '' };
  call.handle({ ...attached, epoch: 0 });
  assert.equal(call.stage, 'listening');
  call.pause(true);
  call.pause(true);
  const line = { type: 'line', who: 'guest', id: 'one', text: 'Question' };
  call.handle({ ...line, epoch: 0 });
  call.handle({ ...line, epoch: 1 });
  call.pause(false);
  call.pause(false);
  call.handle({ ...attached, epoch: 0 });
  assert.equal(call.stage, 'connecting');
  call.handle({ ...attached, epoch: 1 });
  call.handle({ ...line, id: 'other', epoch: 1 });
  call.handle({ ...line, epoch: 1 });
  call.finish();
  call.handle({ ...line, epoch: 1 });
  assert.equal(call.lines.length, 1);
  assert.equal(call.stage, 'ended');
  assert.deepEqual(
    commands.map(({ op, pause }) => (pause === undefined ? op : pause)),
    ['attachWindows', true, false, 'end'],
  );
});

test('A slower profile request cannot restore an older identity', async () => {
  const first = Promise.withResolvers();
  const { model } = mockSession(({ op, id }) => {
    if (op === 'profile')
      return id === 'first' ? first.promise : { profile: { id: 'second' }, prep: null };
    return { ok: true };
  });
  const slow = model.select('first');
  await model.select('second');
  first.resolve({ profile: { id: 'first' }, prep: null });
  await slow;
  assert.equal(model.profile.id, 'second');
  assert.equal(model.form.id, 'second');
});
