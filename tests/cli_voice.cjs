const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { base, token, out, cases, meta, wav, role } = JSON.parse(fs.readFileSync(0, 'utf-8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const output = (file, body) => fs.writeFileSync(path.join(out, file), body);
const result = { ...meta, date: new Date().toISOString(), cases: [], ended: false };
const flush = () => output('metrics.json', JSON.stringify(result, null, 2));
function asWave(pcm, rate) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(pcm.length + 36, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(2 * rate, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
function observe(token) {
  const time = () => performance.timeOrigin + performance.now();
  window.desktop = {
    auth: async () => token,
    visit: async (url) => (window.pair = url),
    overlay: async () => {},
    keys: async () => [],
    onAction(fn) {
      window.act = fn;
    },
    push: (v) => {
      window.view = v;
      const r = window.test;
      if (!r) return;
      r.guestPeak = Math.max(r.guestPeak, v.meters[0]);
      r.hintPeak = Math.max(r.hintPeak, v.meters[2]);
      const lines = v.lines.slice(r.begin);
      if (!r.caption && lines.some((l) => l.who === 'assistant' && l.text.trim()))
        r.caption = time();
      if (!r.heard && lines.some((l) => l.who === 'guest' && l.text.trim())) r.heard = time();
    },
  };
  const WebSocketBase = WebSocket;
  window.WebSocket = class extends WebSocketBase {
    constructor(...a) {
      super(...a);
      this.addEventListener('message', (e) => {
        if (typeof e.data !== 'string') return;
        const m = JSON.parse(e.data);
        if (m.type === 'cliReady') window.models = { requested: m.requested, advisor: m.advisor };
        if (!window.test) return;
        if (m.type === 'cliCaption' && m.role === 'assistant' && /[.!?…]/.test(m.delta))
          window.test.events.push({ kind: 'cliBreak', time: time() });
        if (m.type === 'bankUpdate')
          window.test.events.push({
            kind: 'bank',
            key: m.note?.key || '',
            pages: m.note?.passages?.length || 0,
            status: m.state,
            lookupMs: m.ms,
            holdMs: m.holdMs,
            early: m.early,
            time: time(),
          });
        if (m.type === 'cliAnalysis')
          window.test.events.push({
            kind: m.active ? 'analysis-start' : 'analysis-end',
            time: time(),
          });
        if (m.type === 'evidence') window.test.events.push({ kind: 'profile', time: time() });
      });
    }
  };

  const record = async (track, raw) => {
    if (track.kind !== 'audio') return;
    const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
    try {
      while (true) {
        const { value: chunk, done } = await reader.read();
        if (done) break;
        try {
          const r = raw ? window.test?.raw : window.test;
          if (!r) continue;
          const data = new Float32Array(chunk.numberOfFrames);
          chunk.copyTo(data, { planeIndex: 0, format: 'f32-planar' });
          const pcm = new Int16Array(data.length);
          let power = 0;
          for (let i = 0; i < data.length; i++) {
            power += data[i] * data[i];
            pcm[i] = Math.max(-32768, Math.min(32767, Math.round(data[i] * 32767)));
          }
          const at = time();
          r.rate = chunk.sampleRate;
          if (Math.sqrt(power / data.length) > 0.003) {
            r.first ||= at;
            r.latest = at;
          }
          if (r.blocks.length < 10000) r.blocks.push({ at, pcm });
          else r.overflow = true;
        } finally {
          chunk.close();
        }
      }
    } catch {
      window.trackFailed = true;
    }
  };
  const Player = Audio;
  window.Audio = class extends Player {
    play() {
      const track = this.srcObject?.getAudioTracks?.()[0];
      if (!this.muted && track && this.watched !== track) {
        this.watched = track;
        record(track, false);
      }
      return super.play();
    }
  };
  const Peer = RTCPeerConnection;
  window.RTCPeerConnection = class extends Peer {
    constructor(...args) {
      super(...args);
      window.peer = this;
      this.addEventListener('track', ({ track }) => record(track, true));
    }
    createDataChannel(...a) {
      const ch = super.createDataChannel(...a);
      ch.addEventListener('message', (e) => {
        const msg = JSON.parse(e.data);
        if (
          window.test &&
          ['session.output_transcript.delta', 'output_transcript.added'].includes(msg.type)
        ) {
          const piece = msg.delta || msg.item?.text;
          if (typeof piece === 'string' && /[.!?…]/.test(piece))
            window.test.events.push({
              kind: 'sentence',
              time: time(),
              start: msg.start_ms,
              end: msg.end_ms,
            });
        }
        if (msg.type === 'session.started') {
          const name = msg.session?.model || msg.model;
          if (typeof name === 'string' && /^[a-zA-Z0-9._-]{3,75}$/.test(name))
            window.voiceName = name;
        }
        if (msg.type === 'session.context.appended' && window.test)
          window.test.events.push({ kind: 'received', time: time() });
      });
      return ch;
    }
  };
}
async function one(clip, guest, app, pip) {
  const { id } = clip;
  if (!meta.windowsFixture)
    await guest.evaluate(async (id) => {
      const player = document.querySelector('audio');
      player.src = `/${id}.wav`;
      await new Promise((ok, bad) => {
        player.oncanplaythrough = ok;
        player.onerror = bad;
        player.load();
      });
    }, id);
  await app.evaluate(() => {
    window.test = {
      begin: window.view.lines.length,
      guestPeak: 0,
      hintPeak: 0,
      blocks: [],
      raw: { blocks: [] },
      events: [],
    };
  });
  const when = meta.windowsFixture
    ? await guest.evaluate(
        async ({ c, token }) => {
          const r = await fetch(`/fixture?case=${encodeURIComponent(c.id)}`, {
            headers: { 'X-Persona': token },
          });
          const end = (await r.json()).when - (c.duration - c.last);
          return { end, expected: end };
        },
        { c: clip, token },
      )
    : await guest.evaluate(async (c) => {
        const player = document.querySelector('audio'),
          now = () => performance.timeOrigin + performance.now();
        const ended = new Promise((r) => (player.onended = () => r(now() - (c.duration - c.last))));
        await player.play();
        const expected = now() - player.currentTime * 1000 + c.last;
        return { end: await ended, expected };
      }, clip);

  await app.waitForFunction(
    ({ end, silent }) => {
      const t = performance.timeOrigin + performance.now(),
        r = window.test;
      return (
        window.view.error ||
        (!r.first && t - end > (silent ? 5100 : 12000)) ||
        (r.latest && t - r.latest > 1860 && t - end > 3150)
      );
    },
    { end: when.end, silent: id === 'N1' },
    { timeout: 78000 },
  );
  const res = await app.evaluate(
    ({ end, wav }) => {
      const r = window.test,
        v = window.view;
      window.test = null;
      const quietMs = r.latest
        ? Math.floor(performance.timeOrigin + performance.now() - r.latest)
        : null;
      if (r.overflow || (quietMs !== null && quietMs < 1860))
        throw Error('Incomplete response audio. Stopping before the next case.');
      const encode = (src) => {
        if (!wav || !src.first) return '';
        const blocks = src.blocks.filter(
          (b) => b.at >= src.first - 230 && b.at <= src.latest + 280,
        );
        let bin = '';
        for (const b of blocks) bin += String.fromCharCode(...new Uint8Array(b.pcm.buffer));
        return btoa(bin);
      };
      const ms = (t) => (t ? Math.round(t - end) : null);
      const items = v.lines.slice(r.begin).map((l) => ({ role: l.who, text: l.text.trim() }));
      return {
        firstAudioMs: ms(r.first),
        lastAudioMs: ms(r.latest),
        quietMs,
        textMs: ms(r.caption),
        firstGuestTextMs: ms(r.heard),
        events: r.events.map((e) => ({ ...e, time: ms(e.time) })),
        items,
        guestPeak: r.guestPeak,
        hintPeak: r.hintPeak,
        error: v.error || '',
        stage: v.stage,
        trackFailed: !!window.trackFailed,
        rate: r.rate,
        audio: encode(r),
        unpaced: encode(r.raw),
        incomingRate: r.raw.rate,
        rawFirstMs: ms(r.raw.first),
        rawLastMs: ms(r.raw.latest),
      };
    },
    { end: when.end, wav },
  );
  const { audio, rate, unpaced, incomingRate, ...metrics } = res;
  if (audio) output(`${id}.wav`, asWave(Buffer.from(audio, 'base64'), rate));
  if (unpaced) output(`${id}-raw.wav`, asWave(Buffer.from(unpaced, 'base64'), incomingRate));
  const record = {
    ...clip,
    ...metrics,
    clockDriftMs: Math.round(when.end - when.expected),
    silent: res.firstAudioMs == null && !res.items.some((x) => x.role === 'assistant'),
  };
  result.cases.push(record);
  flush();
  console.log(
    id,
    JSON.stringify({
      voice: res.firstAudioMs,
      text: res.textMs,
      events: res.events,
      items: res.items,
      drift: record.clockDriftMs,
      error: res.error,
    }),
  );
  assert(!res.error && res.stage === 'listening', 'Session stopped');
  assert(res.guestPeak > 0.008 && !res.trackFailed, 'Missing playback or failed receiver');
  await pip.evaluate((v) => window.setView(v), await app.evaluate(() => window.view));
  await pip.waitForTimeout(120);
  if (res.items.length) {
    const text = await pip.locator('.lines').innerText();
    assert(
      res.items.every((x) => !x.text || text.includes(x.text.slice(0, 24))),
      'Missing text in overlay',
    );
  }
  await pip.screenshot({ path: path.join(out, `${id}-overlay.png`) });
  await app.screenshot({ path: path.join(out, `${id}-chat.png`) });
}
async function run() {
  const browser = await chromium.launch({
    headless: true,
    ignoreDefaultArgs: ['--mute-audio'],
    executablePath:
      process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    args: [
      '--disable-background-networking',
      '--autoplay-policy=no-user-gesture-required',
      '--auto-select-tab-capture-source-by-title=DotPersona QA conference 9AZ2',
      '--enable-usermedia-screen-capturing',
      '--disable-audio-output',
    ],
  });
  const errors = [],
    external = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 875 } });
    ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(e.name)));
    await ctx.route('**/*', (r) => {
      if (!r.request().url().startsWith(`${base}/`)) {
        external.push(true);
        return r.abort();
      }
      return r.continue();
    });
    const guest = await ctx.newPage();
    await guest.goto(`${base}/call`);
    const app = await ctx.newPage();
    await app.addInitScript(observe, token);
    if (meta.windowsFixture)
      await app.addInitScript(() => {
        document.addEventListener('readystatechange', () => {
          if (window.desktop) window.desktop.systemAudio = true;
        });
        navigator.mediaDevices.getUserMedia = navigator.mediaDevices.getDisplayMedia = async () => {
          throw Error('Real capture forbidden');
        };
      });
    const pip = await ctx.newPage();
    await pip.setViewportSize({ width: 448, height: 590 });
    await pip.addInitScript(() => {
      window.desktop = {
        command() {},
        onState(f) {
          window.setView = f;
        },
      };
    });
    await pip.goto(`${base}/?view=overlay`);
    await app.goto(`${base}/`);
    await app
      .locator('.profile')
      .filter({ hasText: `Демо · ${role}` })
      .waitFor();
    await app.getByTestId('codex').click();
    await app
      .getByTestId('connect')
      .filter({ hasText: meta.windowsFixture ? 'Подключить Windows' : 'Подключить вкладку' })
      .waitFor({ timeout: 24000 });
    await app.screenshot({ path: path.join(out, 'home.png') });
    await app.getByTestId('connect').click();
    const checks = app.locator('dialog .check input');
    await checks.first().waitFor();
    assert.equal(await checks.count(), 2);
    assert.equal(
      await app
        .locator('dialog')
        .getByText(/расход API-кредитов/)
        .count(),
      0,
    );
    const start = app.getByTestId('start-capture');
    assert(await start.isDisabled());
    await checks.first().check();
    assert(await start.isDisabled());
    await checks.last().check();
    await app.screenshot({ path: path.join(out, 'consent.png') });
    let at = Date.now(),
      bridge;
    if (meta.windowsFixture)
      assert.equal(await app.getByTestId('source-windows').getAttribute('aria-pressed'), 'true');
    await start.click();
    if (!meta.windowsFixture) {
      await app.waitForFunction(() => window.pair);
      bridge = await ctx.newPage();
      await bridge.addInitScript(() => {
        const capture = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getDisplayMedia = async (options) => {
          options.audio.suppressLocalAudioPlayback = true;
          return capture(options);
        };
        navigator.mediaDevices.getUserMedia = async () => {
          throw Error('Physical microphone forbidden');
        };
      });
      await bridge.goto(await app.evaluate(() => window.pair));
      await bridge.locator('#start:enabled').waitFor();
      await bridge.locator('#mic').uncheck();
      at = Date.now();
      await bridge.locator('#start').click();
    }
    await app.waitForFunction(
      () => window.view?.stage === 'listening' || window.view?.error,
      null,
      { timeout: 85000 },
    );
    result.setupMs = Date.now() - at;
    const state = await app.evaluate(() => ({
      error: window.view.error,
      mode: window.view.mode,
      mic: window.view.hasMic,
      model: window.voiceName || null,
    }));
    console.log('Connected', result.setupMs, JSON.stringify(state));
    assert(!state.error && state.mode === 'codex' && !state.mic, 'CLI or audio unavailable');
    result.reportedModel = state.model;
    Object.assign(result, await app.evaluate(() => window.models));
    assert(result.requested === 'gpt-live-1.2' && result.advisor, 'Missing model selection');
    await sleep(600);
    for (const c of cases) await one(c, guest, app, pip);
    if (meta.windowsFixture) {
      await app.evaluate(() => {
        window.oldPeer = window.peer;
        window.act('listen-off');
      });
      await app.waitForFunction(
        () => window.view.stage === 'paused' && window.oldPeer.connectionState === 'closed',
      );
      const before = await app.evaluate(() => window.view.lines.length);
      const resume = Date.now();
      await app.evaluate(() => window.act('listen-on'));
      await app.waitForFunction(
        () =>
          (window.view.stage === 'listening' && window.oldPeer !== window.peer) ||
          window.view.error,
        null,
        { timeout: 85000 },
      );
      result.reconnectMs = Date.now() - resume;
      await sleep(2200);
      assert(
        await app.evaluate(
          (n) =>
            window.view.stage === 'listening' &&
            !window.view.error &&
            window.view.lines.length === n,
          before,
        ),
      );
      console.log('Reconnected without replay', result.reconnectMs);
    } else {
      await app.getByTestId('pause').click();
      await bridge.waitForFunction(() => document.querySelector('#badge').textContent === 'Пауза');
      await app.getByTestId('pause').click();
      await bridge.waitForFunction(
        () => document.querySelector('#badge').textContent === 'Идёт передача',
      );
    }
    await app.getByTestId('stop').click();
    if (bridge)
      await bridge.waitForFunction(
        () => document.querySelector('#badge').textContent === 'Отключено',
      );
    await app.waitForFunction(() => window.peer.connectionState === 'closed');
    result.ended = true;
    flush();
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    for (const r of result.cases) {
      if (r.id === 'N1') console.log(r.silent ? 'N1 · silence' : 'N1 · natural response');
      else
        assert(
          r.firstAudioMs != null &&
            r.rawFirstMs != null &&
            r.textMs != null &&
            r.items.some((l) => l.role === 'guest') &&
            r.hintPeak > 0,
          `Missing voice or captions for ${r.id}`,
        );
    }
  } finally {
    for (const context of browser.contexts()) await context.close();
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e.message.slice(0, 320).replaceAll(token, '[hidden]'));
  process.exitCode = 1;
});
