const test = require('node:test');
const assert = require('node:assert/strict');
const { compile } = require('./renderer.cjs');
const renderer = compile('protocol/events', 'retrieval', 'analysis', 'turns', 'captions');
const { readServerEvent, readLiveEvent, QuestionSearch, ExpertAnalysis, addDelta } = renderer();

test('Invalid and unknown events do not change the transcript', () => {
  for (const data of ['null', '{}', '{', '{"type":"future.event"}', '[]', 1, undefined]) {
    assert.equal(readServerEvent(data), undefined);
    assert.equal(readLiveEvent(data, true), undefined);
  }
  assert.equal(
    readServerEvent(JSON.stringify({ id: 'm', type: 'level', ch: 3, value: 1 })),
    undefined,
  );
  assert.equal(
    readServerEvent(JSON.stringify({ id: 'm', type: 'level', ch: 1, value: 8 })),
    undefined,
  );
  const frame = new ArrayBuffer(16);
  assert.equal(readServerEvent(frame), frame);
});

test('Codex and API transcript formats agree', () => {
  const delta = 'С чего начнёте?';
  const provider = JSON.stringify({
    type: 'input_transcript.added',
    item: { text: delta },
    start_ms: 20,
    end_ms: 380,
  });
  const api = JSON.stringify({
    type: 'session.input_transcript.delta',
    delta,
    start_ms: 20,
    end_ms: 380,
  });
  assert.deepEqual(readLiveEvent(provider, true), readLiveEvent(api, false));
  assert.equal(readLiveEvent(provider, false), undefined);
  const next = readLiveEvent(api, false);
  const lines = addDelta([], next);
  const more = addDelta(lines, { ...next, start_ms: 410, end_ms: 700, delta: ' С базы?' });
  assert.equal(more.length, 1);
  assert.equal(lines[0].text, delta);
  assert.equal(more[0].text, 'С чего начнёте? С базы?');
});

test('Coalesce search and discard pending queries when listening stops', async () => {
  const search = new QuestionSearch();
  const probes = [];
  const append = (delta, start) =>
    search.append({ delta, start_ms: start, end_ms: start + 40 }, true, (probe) =>
      probes.push(probe),
    );
  append('Сколько', 10);
  append(' складов?', 70);
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(probes.length, 1);
  assert.equal(probes[0].text, 'Сколько складов?');
  append('А если без облака?', 3100);
  assert.equal(search.constrained, true);
  search.clear();
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(probes.length, 1);
});

test('Late expert replies cannot overwrite a new answer', () => {
  const analysis = new ExpertAnalysis();
  analysis.begin('new');
  const send = (id, event) => analysis.update({ type: 'response.event', delegation_id: id, event });
  send('old', { type: 'response.output_text.delta', delta: 'ignored' });
  assert.equal(analysis.text, '');
  send('new', {
    type: 'response.output_item.done',
    item: {
      type: 'message',
      content: [
        {
          type: 'output_text',
          text: 'Подсказка',
          annotations: [
            { type: 'url_citation', url: 'https://' },
            { type: 'url_citation', url: 'https://docs.python.org/' },
            { type: 'url_citation', url: 'https://docs.python.org/' },
          ],
        },
      ],
    },
  });
  send('new', { type: 'response.completed' });
  assert.equal(analysis.pending, false);
  assert.equal(analysis.text, 'Подсказка');
  assert.equal(analysis.sources.length, 1);
});
