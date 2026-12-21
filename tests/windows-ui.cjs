const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { base, token } = JSON.parse(fs.readFileSync(0, 'utf-8'));
const sleep = (n) => new Promise((r) => setTimeout(r, n));
async function run() {
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    args: [
      '--disable-background-networking',
      '--autoplay-policy=no-user-gesture-required',
      '--disable-audio-output',
    ],
  });
  const errors = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 875 } });
    await ctx.route('**/*', (r) => {
      if (r.request().url().startsWith(`${base}/`)) return r.continue();
      errors.push('external request');
      return r.abort();
    });
    const app = await ctx.newPage();
    app.on('pageerror', (err) => errors.push(err.message));
    app.setDefaultTimeout(11000);
    await app.addInitScript((token) => {
      const forbidden = () => {
        throw Error('mic, screen or tab requested');
      };
      navigator.mediaDevices.getUserMedia = forbidden;
      navigator.mediaDevices.getDisplayMedia = forbidden;
      window.desktop = {
        auth: async () => token,
        visit: forbidden,
        overlay: async () => {},
        systemAudio: true,
        pickBooks: async () => false,
        keys: async (on) => {
          window.keys = on;
          return [];
        },
        onAction(fn) {
          window.act = fn;
        },
        push: (v) => (window.v = v),
        exportDocs: () => {},
      };
      const real = fetch,
        RTC = RTCPeerConnection;
      window.calls = [];
      window.peers = [];
      window.messages = [];
      window.inbound = 0;
      window.RTCPeerConnection = class extends RTC {
        constructor(...a) {
          super(...a);
          window.peers.push(this);
        }
      };
      const NativeWS = WebSocket;
      window.WebSocket = class extends NativeWS {
        constructor(...a) {
          super(...a);
          this.addEventListener('message', (e) => {
            if (e.data instanceof ArrayBuffer) window.inbound++;
          });
        }
      };
      window.fetch = async (url, args) => {
        if (url !== '/api') return real(url, args);
        const req = JSON.parse(args.body);
        if (req.op === 'begin')
          window.sentSpeech = [req.pace, req.sentencePause, req.fillers, req.eagerness];
        if (req.op !== 'live') return real(url, args);
        window.calls.push(req.epoch);
        const peer = new RTC({ iceServers: [] }),
          ac = new AudioContext({ sampleRate: 48000 });
        await ac.resume();
        const dest = ac.createMediaStreamDestination(),
          osc = ac.createOscillator(),
          gain = ac.createGain();
        gain.gain.value = 0.08;
        osc.connect(gain).connect(dest);
        osc.start();
        window.remote = peer;
        peer.ondatachannel = ({ channel }) => {
          window.chan = channel;
          channel.onopen = () => channel.send(JSON.stringify({ type: 'session.started' }));
          channel.onmessage = ({ data }) => {
            const m = JSON.parse(data);
            window.messages.push(m);
            if (m.type === 'session.close') {
              channel.send(JSON.stringify({ type: 'session.closed' }));
              setTimeout(() => {
                peer.close();
                ac.close();
              }, 240);
            }
          };
        };
        await peer.setRemoteDescription({ type: 'offer', sdp: req.sdp });
        peer.addTrack(dest.stream.getAudioTracks()[0], dest.stream);
        await peer.setLocalDescription(await peer.createAnswer());
        if (peer.iceGatheringState !== 'complete')
          await new Promise((r) => {
            peer.onicegatheringstatechange = () => {
              if (peer.iceGatheringState === 'complete') r();
            };
          });
        return new Response(JSON.stringify({ sdp: peer.localDescription.sdp }), { status: 200 });
      };
    }, token);
    await app.goto(`${base}/`);
    const item = (name) => app.getByTestId(name);
    const wait = (fn) => app.waitForFunction(fn);
    const shot = async (label) => {
      fs.mkdirSync('runtime/screens', { recursive: true });
      await app.screenshot({ path: `runtime/screens/${label}.png` });
    };
    await app.locator('[data-testid="connect"]:enabled').waitFor();
    await item('profiles').click();
    await app.locator('.profiles button').filter({ hasText: 'Пример · 1С' }).click();
    await app.locator('.profile').filter({ hasText: 'Пример · 1С' }).waitFor();
    assert.equal(await item('source-windows').getAttribute('aria-pressed'), 'true');
    assert.equal(await item('depth').inputValue(), 'interview');
    await item('source-tab').click();
    assert((await item('connect').innerText()).includes('вкладку'));
    await item('source-windows').click();
    await item('codex').click();
    await sleep(310);
    await shot('win-home');
    await item('book-open').click();
    await item('book-probe').click();
    await item('book-result').filter({ hasText: 'Том 1' }).waitFor();
    assert((await item('book-result').innerText()).includes('Том 2'));
    assert((await item('book-result').innerText()).includes('без отправки'));
    await shot('win-probe');
    await app.keyboard.press('Escape');
    await app.setViewportSize({ width: 915, height: 620 });
    await shot('win-small');
    await app.setViewportSize({ width: 1300, height: 875 });
    await item('nav-settings').click();
    await item('book-panel').waitFor();
    const speech = async () =>
      Promise.all(
        ['pace', 'sentence-pause', 'fillers', 'eagerness'].map((id) => item(id).inputValue()),
      );
    const initial = ['slow', 'medium', 'casual', 'medium'];
    assert.deepEqual(await speech(), initial, 'Migrate the former fast default');
    await item('speech-settings').scrollIntoViewIfNeeded();
    await sleep(220);
    await shot('win-speech');
    assert((await item('speech-settings').innerText()).includes('То есть я бы'));
    await item('pace').selectOption('fast');
    await item('sentence-pause').selectOption('long');
    await item('fillers').selectOption('off');
    await item('eagerness').selectOption('low');
    assert(!(await item('speech-settings').innerText()).includes('То есть я бы'));
    await sleep(475);
    await app.reload();
    await app.locator('[data-testid="connect"]:enabled').waitFor();
    await item('nav-settings').click();
    assert.deepEqual(
      await speech(),
      ['fast', 'long', 'off', 'low'],
      'Explicit values survive a restart',
    );
    await item('speech-reset').click();
    assert.deepEqual(await speech(), initial);
    await item('bank-panel')
      .locator('textarea')
      .fill('Чем отличаются регистры накопления от регистров расчёта?');
    await item('bank-probe').click();
    await item('bank-result').filter({ hasText: 'Том 1' }).waitFor();
    assert((await item('bank-result').innerText()).includes('Том 2'));
    await item('bank-result').scrollIntoViewIfNeeded();
    await shot('win-book');
    await item('nav-call').click();
    await item('check-audio').click();
    await app.locator('dialog').waitFor();
    assert(await item('start-capture').isDisabled());
    await app.locator('dialog .check input').check();
    await item('start-capture').click();
    await wait(() => window.v?.stage === 'listening' && window.v.meters[0] > 0.12);
    assert(
      await app.evaluate(
        () =>
          !window.v.hasMic &&
          !window.inbound &&
          !window.calls.length &&
          window.keys &&
          !('interrupt' in window.v.prefs),
      ),
    );
    await item('output-test').click();
    await sleep(1150);
    assert(await item('output-test').isEnabled());
    await shot('win-check');
    await item('stop').click();
    await wait(() => !window.keys);
    await item('online').click();
    await item('connect').click();
    await app.locator('dialog').waitFor();
    assert.equal(await app.locator('dialog .toggle').filter({ hasText: 'Мои реплики' }).count(), 0);
    await app.locator('dialog .check input').nth(0).check();
    await app.locator('dialog .check input').nth(1).check();
    await item('start-capture').click();
    await wait(
      () => window.v.stage === 'listening' && window.v.meters[2] > 0 && window.inbound > 15,
    );
    assert.deepEqual(await app.evaluate(() => window.sentSpeech), initial);
    await app.evaluate(() =>
      window.chan.send(
        JSON.stringify({
          type: 'session.input_transcript.delta',
          delta: 'А регистры накопления от регистров расчета чем отличаются?',
          start_ms: 1010,
          end_ms: 1510,
        }),
      ),
    );
    await wait(() => window.v.lines.length === 1 && window.v.reference?.key === 'register-pair');
    const floating = await ctx.newPage();
    await floating.setViewportSize({ width: 448, height: 590 });
    await floating.addInitScript(() => {
      window.desktop = {
        command() {},
        onState(f) {
          window.show = f;
          return () => {};
        },
      };
    });
    await floating.goto(`${base}/?view=overlay`);
    await floating.waitForFunction(() => window.show);
    await floating.evaluate((v) => window.show(v), await app.evaluate(() => window.v));
    await floating.getByTestId('overlay-reference').click();
    await floating.getByTestId('overlay-reading').filter({ hasText: 'Том 2' }).waitFor();
    assert(
      await floating.evaluate(
        () =>
          document.querySelector('.overlay footer').getBoundingClientRect().bottom <=
          innerHeight + 1,
      ),
    );
    await floating.screenshot({ path: 'runtime/screens/win-reference.png' });
    await floating.close();
    await app.evaluate(() => {
      window.act('listen-off');
      window.act('listen-off');
    });
    await wait(() => window.v.stage === 'paused' && window.peers[0].connectionState === 'closed');
    const frames = await app.evaluate(() => window.inbound);
    await sleep(520);
    assert(
      await app.evaluate(
        (n) =>
          window.inbound === n &&
          window.v.meters.every((v) => v === 0) &&
          window.calls.length === 1,
        frames,
      ),
    );
    await shot('win-paused');
    await app.evaluate(() => {
      window.act('listen-on');
      window.act('listen-on');
    });
    await wait(
      () => window.v.stage === 'listening' && window.v.meters[0] > 0.1 && window.v.meters[2] > 0,
    );
    assert.deepEqual(await app.evaluate(() => window.calls), [0, 1]);
    assert.equal(await app.evaluate(() => window.v.lines.length), 1);
    await app.evaluate(() => window.act('mute'));
    await wait(() => window.v.prefs.mute && window.v.meters[2] === 0 && window.v.meters[0] > 0.1);
    await app.evaluate(() => window.act('mute'));
    await wait(() => window.v.meters[2] > 0.01);
    await item('stop').click();
    await wait(() => !window.keys && window.peers.every((p) => p.connectionState === 'closed'));
    await app.setViewportSize({ width: 900, height: 610 });
    await shot('win-small');
    assert(
      await app.evaluate(() =>
        [document.body, ...document.querySelectorAll('.rail,.panel,.chat')].every(
          (e) => e.scrollWidth <= e.clientWidth + 3,
        ),
      ),
    );
    assert.deepEqual(errors, []);
    console.log(
      'OK: Windows UI, local book preview, no mic, consent, PCM, two-way WebRTC, off/on, no queued playback, manual mute, teardown.',
    );
  } finally {
    for (const context of browser.contexts()) await context.close();
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e.stack?.slice(0, 600));
  process.exitCode = 1;
});
