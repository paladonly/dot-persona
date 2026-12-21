const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
const js = buildSync({
  entryPoints: ['ui/speech.ts'],
  platform: 'node',
  bundle: true,
  format: 'cjs',
  write: false,
}).outputFiles[0].text;
const lib = { exports: {} };
new Function('module', 'exports', js)(lib, lib.exports);
const { SpeechPacer } = lib.exports;
const rate = 48000,
  block = 128;
const defaults = { pace: 'slow', sentencePause: 'medium' };
function processAudio(input, options = defaults, marks = [], cut) {
  const p = new SpeechPacer(options),
    extra = 9 * rate;
  const arr = new Float32Array(input.length + extra + block);
  const res = new Float32Array(arr.length);
  arr.set(input);
  let marker = 0,
    stopped = false,
    maxBuffer = 0;
  for (let at = 0; at + block <= arr.length; at += block) {
    if (marker < marks.length && at / rate >= marks[marker]) {
      p.sentence();
      marker++;
    }
    if (!stopped && cut && at >= cut * rate) {
      p.reset();
      stopped = true;
    }
    p.process(arr.subarray(at, at + block), res.subarray(at, at + block));
    maxBuffer = Math.max(maxBuffer, p.buffered);
  }
  assert(maxBuffer < 8.15, 'unbounded delay');
  let start = -1,
    end = -1;
  for (let i = 0; i < res.length; i++) {
    assert(Number.isFinite(res[i]) && Math.abs(res[i]) < 1.001);
    if (Math.abs(res[i]) > 0.003) {
      if (start < 0) start = i;
      end = i;
    }
  }
  return {
    samples: res,
    start: start / rate,
    end: end / rate,
    duration: (end - start) / rate,
    maxBuffer,
  };
}
function tone(seq) {
  const out = new Float32Array(Math.round(seq.reduce((n, [s]) => n + s, 0) * rate));
  let i = 0;
  for (const [sec, hz] of seq) {
    for (let j = 0; j < Math.round(rate * sec); j++)
      out[i++] = 0.3 * Math.sin((2 * Math.PI * hz * j) / rate);
  }
  return out;
}
function pitch(samples, from, until) {
  let n = 0;
  for (let i = Math.round(from * rate); i < Math.round(until * rate); i++)
    if (samples[i] > 0 && samples[i - 1] <= 0) n++;
  return n / (until - from);
}
function maxGap(result) {
  let longest = 0,
    last = Math.ceil(result.start * rate);
  for (let i = last; i <= Math.floor(result.end * rate); i++)
    if (Math.abs(result.samples[i]) > 0.01) {
      longest = Math.max(longest, i - last);
      last = i;
    }
  return longest / rate;
}
function run() {
  const t = tone([[3, 213]]);
  const slow = processAudio(t);
  const regular = processAudio(t, { pace: 'natural', sentencePause: 'short' });
  assert(slow.start < 0.07, 'slow start');
  assert(slow.duration > 3.5 && slow.duration < 3.72, 'requires audible slowing');
  assert(Math.abs(regular.duration - 3) < 0.03, 'no slowdown requested');
  for (const hertz of [133, 213, 322]) {
    const sample = processAudio(tone([[3, hertz]]));
    assert(Math.abs(pitch(sample.samples, 0.2, 3.2) - hertz) < 1, 'pitch preservation');
  }
  const speech = tone([
    [2.5, 196],
    [0.17, 0],
    [1.2, 260],
  ]);
  const small = maxGap(processAudio(speech, { ...defaults, sentencePause: 'short' }, [1.9]));
  const medium = maxGap(processAudio(speech, defaults, [1.9]));
  const long = maxGap(processAudio(speech, { ...defaults, sentencePause: 'long' }, [1.9]));
  assert(small < 0.22 && medium > 0.5 && medium < 0.7 && long > 0.84 && long < 1.01, {
    small,
    medium,
    long,
  });
  assert(maxGap(processAudio(speech, defaults, [])) < 0.22, 'quiet consonant is not a sentence');
  assert(maxGap(processAudio(t, defaults, [1.3])) < 0.01, 'never break voiced syllables');
  assert(
    maxGap(
      processAudio(
        tone([
          [2, 227],
          [0.96, 0],
          [1, 227],
        ]),
        defaults,
        [1.5],
      ),
    ) < 1.04,
    'long pause not doubled',
  );
  const reset = processAudio(
    tone([
      [2.4, 212],
      [1, 0],
    ]),
    defaults,
    [],
    2.4,
  );
  assert(reset.end < 2.41, 'previous answer replayed');
  const idle = processAudio(
    tone([
      [2, 0],
      [1, 175],
      [5, 0],
      [1, 221],
    ]),
  );
  assert(idle.start >= 2 && idle.start < 2.07);
  assert(idle.end < 9.3, 'quiet time must restore low latency');
  const longAnswer = processAudio(
    tone([
      [67, 182],
      [2, 0],
      [1, 220],
    ]),
  );
  assert(longAnswer.maxBuffer < 8.15 && longAnswer.maxBuffer >= 5.4);
  assert(
    Math.abs(pitch(longAnswer.samples, 64, 68) - 182) < 1.5,
    'no voice truncation near queue bound',
  );
  console.log('OK: tempo, pitch, gaps, boundaries, resets, long response, idle catch-up', {
    startMs: Math.round(slow.start * 1000),
    rate: (3 / slow.duration).toFixed(2),
    pauseMs: [small, medium, long].map((x) => Math.round(x * 1000)),
    maxBuffer: longAnswer.maxBuffer.toFixed(2),
  });
}
if (require.main === module) run();
module.exports = { processAudio };
