const fs = require('node:fs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const { base, token } = JSON.parse(fs.readFileSync(0, 'utf-8'));
const source = 'DotPersona Synthetic Conference 5H92';
async function run() {
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    ignoreDefaultArgs: ['--mute-audio'],
    args: [
      '--disable-background-networking',
      '--autoplay-policy=no-user-gesture-required',
      `--auto-select-tab-capture-source-by-title=${source}`,
      '--enable-usermedia-screen-capturing',
      '--disable-audio-output',
    ],
  });
  const external = [],
    errors = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 875 } });
    await ctx.route('**/*', (r) => {
      const url = r.request().url();
      if (!url.startsWith(`${base}/`)) {
        external.push(new URL(url).hostname);
        return r.abort();
      }
      return r.continue();
    });
    const guest = await ctx.newPage();
    await guest.goto(`${base}/call`);
    const app = await ctx.newPage();
    app.on('pageerror', (e) => errors.push(e.message));
    await app.addInitScript((token) => {
      const NativeAudio = Audio;
      window.Audio = class extends NativeAudio {
        constructor(...a) {
          super(...a);
          window.players ??= [];
          window.players.push(this);
        }
      };
      window.desktop = {
        auth: async () => token,
        visit: async (url) => (window.pair = url),
        overlay: async () => {},
        keys: async () => [],
        onAction() {},
        push: (view) => {
          window.pip = view;
          if (view.talking && window.players?.length)
            window.voiceWhileTalking = window.players[0].volume;
        },
        exportDocs: () => {},
      };
      const peer = new RTCPeerConnection({ iceServers: [] });
      window.peer = peer;
      const ctx = new AudioContext({ sampleRate: 48000 });
      window.stats = { frames: 0, max: 0, sent: 0, amp: 0 };
      const Socket = WebSocket;
      window.WebSocket = class extends Socket {
        constructor(...args) {
          super(...args);
          this.addEventListener('message', (e) => {
            if (e.data instanceof ArrayBuffer) {
              window.stats.frames++;
              window.stats.max = Math.max(window.stats.max, ...new Int16Array(e.data.slice(1)));
            }
          });
        }
      };
      const Writer = AudioWorkletNode;
      window.AudioWorkletNode = class extends Writer {
        constructor(...args) {
          super(...args);
          if (args[1] !== 'outgoing') return;
          window.outgoing = this;
          const write = this.port.postMessage.bind(this.port);
          this.port.postMessage = (data, transfer) => {
            if (data) {
              window.stats.sent++;
              window.stats.amp = Math.max(window.stats.amp, ...new Int16Array(data));
            }
            return write(data, transfer);
          };
        }
      };
      const RTC = RTCPeerConnection;
      window.RTCPeerConnection = class extends RTC {
        constructor(...a) {
          super(...a);
          window.sender = this;
        }
      };
      const ana = ctx.createAnalyser();
      const silent = ctx.createGain();
      silent.gain.value = 0.0001;
      ana.connect(silent).connect(ctx.destination);
      const reply = ctx.createMediaStreamDestination();
      const tone = ctx.createOscillator(),
        quiet = ctx.createGain();
      quiet.gain.value = 0.0001;
      tone.connect(quiet).connect(reply);
      tone.start();
      window.testCtx = ctx;
      window.pcmPeak = 0;
      window.events = [];
      window.realCloudRequests = 0;
      peer.ontrack = ({ track }) => {
        window.streamSource = ctx.createMediaStreamSource(new MediaStream([track]));
        window.streamSource.connect(ana);
        window.player = new Audio();
        window.player.volume = 0.0001;
        window.player.srcObject = new MediaStream([track]);
        window.player.play();
        const block = new Float32Array(ana.fftSize);
        const timer = setInterval(() => {
          if (peer.connectionState === 'closed') return clearInterval(timer);
          ana.getFloatTimeDomainData(block);
          window.pcmPeak = Math.max(window.pcmPeak, ...block);
        }, 14);
      };
      peer.ondatachannel = ({ channel }) => {
        window.channel = channel;
        window.server = (m) => channel.send(JSON.stringify(m));
        channel.onmessage = (e) => {
          const m = JSON.parse(e.data);
          window.events.push(m);
          if (m.type === 'session.close') {
            window.server({ type: 'session.closed' });
            setTimeout(() => peer.close(), 150);
          }
        };
        channel.onopen = () => window.server({ type: 'session.started' });
        window.say = (delta, start_ms, who = 'input') =>
          window.server({
            type: `session.${who}_transcript.delta`,
            delta,
            start_ms,
            end_ms: start_ms + 500,
          });
      };
      const orig = window.fetch;
      window.fetch = async (url, params) => {
        if (url !== '/api' || JSON.parse(params.body).op !== 'live') return orig(url, params);
        const m = JSON.parse(params.body);
        await ctx.resume();
        await peer.setRemoteDescription({ type: 'offer', sdp: m.sdp });
        if (!window.receiveOnly) peer.addTrack(reply.stream.getAudioTracks()[0], reply.stream);
        await peer.setLocalDescription(await peer.createAnswer());
        if (peer.iceGatheringState !== 'complete')
          await new Promise((r) => {
            peer.onicegatheringstatechange = () => {
              if (peer.iceGatheringState === 'complete') r();
            };
          });
        return new Response(JSON.stringify({ sdp: peer.localDescription.sdp }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      };
    }, token);
    await app.goto(`${base}/`);
    await app.evaluate(
      (mode) => (window.receiveOnly = mode),
      process.argv.includes('--receive-only'),
    );
    await app.locator('[data-testid="connect"]:enabled').waitFor();
    await app.getByTestId('profiles').click();
    await app.locator('.profiles button').filter({ hasText: 'Пример · 1С' }).click();
    await app.locator('.profile').filter({ hasText: 'Пример · 1С' }).waitFor();
    await app.getByTestId('online').click();
    await app.getByTestId('connect').click();
    await app.locator('dialog').waitFor();
    const mic = app
      .locator('dialog .toggle')
      .filter({ hasText: 'Мои реплики' })
      .getByRole('switch');
    assert.equal(await mic.isChecked(), false);
    await mic.click();
    assert(await app.getByTestId('start-capture').isDisabled());
    await app.locator('dialog .check input').nth(0).check();
    assert(await app.getByTestId('start-capture').isDisabled());
    await app.locator('dialog .check input').nth(1).check();
    await app.getByTestId('start-capture').click();
    await app.waitForFunction(() => window.pair);
    const bridge = await ctx.newPage();
    bridge.on('pageerror', (e) => errors.push(e.message));
    await bridge.addInitScript(() => {
      const capture = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getDisplayMedia = async (options) => {
        options.audio.suppressLocalAudioPlayback = true;
        return capture(options);
      };
      navigator.mediaDevices.getUserMedia = async () => {
        const ctx = new AudioContext({ sampleRate: 48000 });
        await ctx.resume();
        const dest = ctx.createMediaStreamDestination(),
          src = ctx.createBufferSource();
        src.buffer = await ctx.decodeAudioData(await (await fetch('/mine.wav')).arrayBuffer());
        src.connect(dest);
        window.talk = () => src.start();
        window.dropMic = () => dest.stream.getAudioTracks()[0].dispatchEvent(new Event('ended'));
        return dest.stream;
      };
    });
    await bridge.goto(await app.evaluate(() => window.pair));
    await bridge.locator('#start:enabled').click();
    await app.waitForFunction(() => window.pip?.stage === 'listening', null, { timeout: 15000 });
    await guest.evaluate(() => document.querySelector('audio').play());
    await nap(1200);
    console.log(
      'status',
      await app.evaluate(async () => ({
        state: window.peer.connectionState,
        ctx: window.testCtx.state,
        peak: window.pcmPeak,
        meters: window.pip.meters,
        track: window.peer.getReceivers()[0]?.track?.readyState,
        incoming: window.stats,
        ac: window.outgoing?.context?.state,
        sender: [...(await window.sender.getStats())]
          .filter(([, s]) => s.type === 'media-source')
          .map(([, s]) => [s.audioLevel, s.totalAudioEnergy]),
        stats: [...(await window.peer.getStats())]
          .filter(([, s]) => s.type === 'inbound-rtp')
          .map(([, s]) => [s.packetsReceived, s.totalAudioEnergy, s.audioLevel]),
      })),
      await bridge.locator('#guestLevel').evaluate((el) => el.value),
      errors,
    );
    await app.waitForFunction(() => window.pcmPeak > 0.03, null, { timeout: 6000 });
    await app.evaluate(() => window.say('С кем вы работали на проекте Маяк?', 1000));
    await app.waitForFunction(
      () =>
        window.events.some(
          (x) => x.type === 'session.thinking.append' && x.content.includes('Ирина'),
        ),
      null,
      { timeout: 4500 },
    );
    await app.evaluate(() => window.say('Ирина отвечала за правила резерва.', 2600, 'output'));
    await app.evaluate(() =>
      window.say('Маяк. А как бы вы сохранили фотографии без доступа в облако?', 4500),
    );
    await app.evaluate(() => window.say('Рассмотрю хранилище внутри контура.', 5700, 'output'));
    await bridge.evaluate(() => window.talk());
    await app.waitForFunction(
      () => window.pip.lines.some((x) => x.who === 'me' && x.text.includes('идентификатор')),
      null,
      { timeout: 8500 },
    );
    await app.waitForFunction(() => window.voiceWhileTalking > 0);
    assert(
      await app.evaluate(() => window.voiceWhileTalking === window.pip.prefs.volume),
      'mic must leave output at configured volume',
    );
    await bridge.evaluate(() => window.dropMic());
    await app.waitForFunction(
      () =>
        !window.pip.hasMic &&
        window.pip.stage === 'listening' &&
        window.pip.error.includes('Микрофон недоступен'),
    );
    assert(
      await app.evaluate(() => window.peer.connectionState === 'connected'),
      'mic disconnect must not close the guest or assistant channels',
    );
    const info = await app.evaluate(() => ({
      peak: window.pcmPeak,
      items: window.pip.lines.map((x) => [x.who, x.text]),
      facts: window.events
        .filter((e) => e.type === 'session.thinking.append')
        .map((e) => e.content),
    }));
    assert(info.peak > 0.03);
    assert.equal(info.items.filter((x) => x[0] === 'assistant').length, 2);
    assert.equal(info.facts.filter((x) => x.includes('Optional resume')).length, 1);
    assert.equal(info.facts.filter((x) => x.includes('Wearer already said')).length, 1);
    assert(!info.facts.some((x) => /CDN|витрину отделю|готовый ответ/i.test(x)));
    await app.screenshot({ path: 'runtime/screens/21-live-simulation.png' });
    await app.getByTestId('pause').click();
    await bridge.waitForFunction(() => document.querySelector('#badge').textContent === 'Пауза');
    await app.getByTestId('pause').click();
    await bridge.waitForFunction(
      () => document.querySelector('#badge').textContent === 'Идёт передача',
    );
    await app.getByTestId('stop').click();
    await bridge.waitForFunction(
      () => document.querySelector('#badge').textContent === 'Отключено',
    );
    await app.waitForFunction(() => window.events.some((x) => x.type === 'session.close'));
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify(info));
    console.log(
      'OK: real app UI and consent, Chrome audio to local WebRTC peer, synthetic captions, optional facts, pause, close, zero external requests',
    );
  } finally {
    for (const context of browser.contexts()) await context.close();
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
