const fs = require('node:fs');
const { chromium } = require('playwright');
const { buildSync } = require('esbuild');
const assert = require('node:assert/strict');
const { base } = JSON.parse(fs.readFileSync(0, 'utf-8'));
const js = buildSync({
  stdin: {
    contents:
      "export {TurnDetector} from './ui/turns'; export { LiveConnection } from './ui/connection'; export { addDelta } from './ui/captions'; export {defaults} from './ui/types'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: 'iife',
  globalName: 'underTest',
  write: false,
}).outputFiles[0].text;
async function run() {
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    args: [
      '--disable-background-networking',
      '--autoplay-policy=no-user-gesture-required',
      '--mute-audio',
    ],
  });
  try {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log(e.message));
    await ctx.route('**/*', (r) =>
      !r.request().url().startsWith(`${base}/`)
        ? r.abort()
        : r.request().url() === `${base}/test.js`
          ? r.fulfill({ contentType: 'application/javascript', body: js })
          : r.continue(),
    );
    await page.goto(`${base}/call`);
    await page.addScriptTag({ url: `${base}/test.js` });
    await page.evaluate(() => {
      const sent = [];
      const detector = new underTest.TurnDetector();
      const emit = (event, at = performance.now()) => {
        const cue = detector.accept(event, at);
        if (cue) sent.push(cue);
      };
      emit({ type: 'session.input_transcript.delta', delta: 'Почему' }, performance.now() - 2400);
      emit({ type: 'session.output_transcript.delta', delta: 'Проверю' }, performance.now() - 200);
      const guest = (delta) => emit({ type: 'session.input_transcript.delta', delta });
      guest('…');
      guest('Угу.');
      guest(' Ну а');
      if (sent.length) throw Error('An acknowledgement interrupted the earpiece');
      guest(' если');
      guest(' складов два?');
      if (sent.join(',') !== 'interrupt')
        throw Error('A follow-up should clear queued speech once');
      emit({ type: 'session.output_transcript.delta', delta: 'Проверю.' });
      emit({ type: 'output_audio_buffer.cleared' });
      if (sent.join(',') !== 'interrupt,sentence,interrupt')
        throw Error('Missing break or explicit discard');
    });
    for (const native of [false, true]) {
      const info = await page.evaluate(async (native) => {
        const peer = new RTCPeerConnection({ iceServers: [] });
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const until = async (fn) => {
          for (let i = 0; i < 110; i++) {
            if (fn()) return;
            await sleep(50);
          }
          throw Error(`Missing local peer event: ${String(fn)}`);
        };
        const events = [],
          errors = [],
          updates = [];
        const ctx = new AudioContext({ sampleRate: 48000 });
        await ctx.resume();
        const track = ctx.createMediaStreamDestination();
        const tone = ctx.createOscillator();
        tone.frequency.value = 517;
        tone.connect(track);
        tone.start();
        const detector = ctx.createAnalyser();
        let lines = [],
          gotAudio = false,
          done = false,
          invalid = false,
          eventsChannel = '';
        peer.ontrack = (e) => {
          const src = ctx.createMediaStreamSource(new MediaStream([e.track]));
          src.connect(detector);
          gotAudio = true;
        };
        peer.ondatachannel = (e) => {
          const ch = e.channel;
          eventsChannel = ch.label;
          ch.onmessage = (e) => {
            const m = JSON.parse(e.data);
            updates.push(m.type);
            if (m.type === 'session.close') {
              ch.send(JSON.stringify({ type: 'session.closed' }));
              done = true;
            }
          };
          ch.onopen = () => {
            ch.send(JSON.stringify({ type: 'session.started' }));
            for (const [dir, delta, start_ms] of [
              ['input', 'Как', 125],
              ['output', 'Сначала', 220],
              ['input', ' перенести?', 245],
              ['output', ' проверю.', 300],
              ['input', 'А если нельзя?', 2250],
            ]) {
              ch.send(
                JSON.stringify(
                  native
                    ? {
                        type: `${dir}_transcript.added`,
                        item: { type: 'message', text: delta },
                        start_ms,
                        end_ms: start_ms + 30,
                      }
                    : {
                        type: `session.${dir}_transcript.delta`,
                        delta,
                        start_ms,
                        end_ms: start_ms + 30,
                      },
                ),
              );
            }
          };
        };
        window.desktop = { auth: async () => 'synthetic' };
        const realFetch = window.fetch;
        window.fetch = async (url, params) => {
          if (url !== '/api') return realFetch(url, params);
          const m = JSON.parse(params.body);
          if (m.op !== 'live' || m.sdp.includes('m=video') || !m.sdp.includes('m=audio')) {
            invalid = true;
            throw Error('Invalid offer');
          }
          await peer.setRemoteDescription({ type: 'offer', sdp: m.sdp });
          peer.addTrack(track.stream.getAudioTracks()[0], track.stream);
          await peer.setLocalDescription(await peer.createAnswer());
          await until(() => peer.iceGatheringState === 'complete');
          return new Response(JSON.stringify({ sdp: peer.localDescription.sdp }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        };
        const c = new underTest.LiveConnection(
          'loopback',
          underTest.defaults,
          (m) => {
            events.push(m.type);
            if (m.type.includes('_transcript.delta')) lines = underTest.addDelta(lines, m);
          },
          (err) => errors.push(err),
          native ? 'codex' : 'live',
        );
        if (native) {
          c.caption('assistant', 'текст при паузе');
          c.pause(true);
          c.pause(false);
          c.caption('user', 'текст до старта');
          c.pause(true);
          c.pause(false);
        }
        await c.start();
        await until(() => events.includes('session.started') && gotAudio);
        if (native) {
          c.caption('assistant', 'Сначала');
          c.caption('user', 'Как');
        }
        const samples = new Float32Array(detector.fftSize);
        let highest = 0,
          local = 0;
        for (let i = 0; i < 30; i++) {
          const frame = new Int16Array(1536);
          for (let n = 0; n < frame.length; n++)
            frame[n] = Math.sin((i * frame.length + n) * 0.092) * 14500;
          c.frame(frame.buffer);
          await sleep(32);
          detector.getFloatTimeDomainData(samples);
          highest = Math.max(highest, ...samples);
          local = Math.max(local, c.meter());
        }
        c.fact('A verified personal fact');
        if (!native) await until(() => updates.includes('session.thinking.append'));
        if (
          !c.remoteSink?.muted ||
          c.remoteSink.volume !== 0 ||
          !c.earpiece ||
          !c.spoken ||
          c.output.srcObject !== c.spoken.stream ||
          c.remoteSink.srcObject === c.output.srcObject
        )
          throw Error('Only paced output should reach the earpiece');
        const before = c.output.volume;
        c.configure({ ...underTest.defaults, interrupt: true });
        if (c.output.volume !== before || before <= 0)
          throw Error('Legacy duck setting changed volume');
        c.configure({ ...underTest.defaults, mute: true });
        if (c.output.volume !== 0) throw Error('Manual mute failed');
        c.configure(underTest.defaults);
        if (c.output.volume !== before) throw Error('Manual unmute failed');
        c.cut();
        const cut = c.meter();
        c.close();
        if (!native) await until(() => done);
        await sleep(100);
        if (native) {
          const fallback = [];
          const other = new underTest.LiveConnection(
            'sideband',
            underTest.defaults,
            (m) => fallback.push(m.delta),
            (err) => errors.push(err),
            'codex',
          );
          other.caption('user', 'Добрый день');
          await sleep(255);
          other.caption('assistant', 'закрыто');
          other.close();
          await sleep(240);
          if (fallback.join('') !== 'Добрый день') throw Error('Stale or missing subtitle');
        }
        peer.close();
        await ctx.close();
        return {
          highest,
          local,
          before,
          cut,
          errors,
          lines,
          events,
          invalid,
          updates,
          eventsChannel,
        };
      }, native);
      console.log(JSON.stringify(info));
      assert(info.highest > 0.01 && info.local > 0.01, 'bidirectional audio');
      assert(info.before > 0);
      assert.equal(info.cut, 0);
      assert.equal(info.eventsChannel, 'oai-events');
      assert(!info.invalid);
      assert.deepEqual(
        info.lines.map((m) => m.text),
        ['Как перенести?', 'Сначала проверю.', 'А если нельзя?'],
      );
      assert.deepEqual(info.errors, []);
      assert.deepEqual(info.updates, native ? [] : ['session.thinking.append', 'session.close']);
    }
    console.log('OK: WebRTC loopback, audio both ways, manual mute, context, graceful close');
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
