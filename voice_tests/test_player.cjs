const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const title = 'Dot Persona · Вопросы для Live';
const captureTitle = 'DotPersona Synthetic QA Tab 3R44';
const file = pathToFileURL(path.resolve(__dirname, 'LIVE_TEST.html')).href;
const out = path.resolve(__dirname, '../runtime/screens');
fs.mkdirSync(out, { recursive: true });
const errors = [];
async function run() {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
    ignoreDefaultArgs: ['--mute-audio'],
    args: [
      '--disable-background-networking',
      '--autoplay-policy=no-user-gesture-required',
      `--auto-select-tab-capture-source-by-title=${captureTitle}`,
      '--enable-usermedia-screen-capturing',
      '--disable-audio-output',
    ],
  });
  try {
    const ctx = await browser.newContext({
      acceptDownloads: true,
      viewport: { width: 1280, height: 840 },
    });
    ctx.on('request', (req) => {
      if (/^https?:/.test(req.url())) errors.push('Network request');
    });
    const tab = await ctx.newPage();
    tab.on('pageerror', (err) => errors.push(err.message));
    tab.setDefaultTimeout(11000);
    await tab.goto(file);
    assert.equal(await tab.title(), title);
    const cases = fs.readFileSync(path.resolve(__dirname, 'cases.py'), 'utf8');
    const prompts = await tab.evaluate(() =>
      Object.values(suites).map((rows) => rows.map(({ id, q }) => [id, q])),
    );
    assert.equal(prompts.length, 3);
    for (const rows of prompts) {
      assert.deepEqual(
        rows.map(([id]) => id),
        ['S0', 'T1', 'P1', 'P2', 'T2', 'T3', 'T4', 'T5', 'P3', 'N1', 'D1', 'X1', 'X2'],
      );
      for (const [id, q] of rows) assert.ok(cases.includes(q), `Missing test case ${id}`);
    }
    assert.equal(await tab.locator('.q').count(), 13);
    assert.equal(await tab.locator('.q:visible').count(), 1);
    await tab.evaluate(async () => {
      if (Object.values(suites).flat().length !== 39) throw Error('Expected three suites');
      for (const c of Object.values(suites).flat()) {
        const a = new Audio(`data:audio/wav;base64,${c.sound}`);
        await new Promise((ok, fail) => {
          a.onloadedmetadata = ok;
          a.onerror = () => fail(new Error(c.id));
        });
        if (Math.abs(a.duration * 1000 - c.duration) > 1 || c.last > c.duration || c.last < 800)
          throw Error(`${c.id} duration`);
      }
    });
    await tab.evaluate((name) => {
      document.title = name;
    }, captureTitle);
    const listener = await ctx.newPage();
    await listener.goto(file);
    await listener.evaluate(() => {
      document.title = 'Synthetic tab capture QA';
      document.body.innerHTML = '<button id="open">Test</button>';
    });
    await listener.click('#open');
    await listener.evaluate(async () => {
      const s = await Promise.race([
        navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: { suppressLocalAudioPlayback: true },
          selfBrowserSurface: 'exclude',
          surfaceSwitching: 'exclude',
          systemAudio: 'exclude',
          monitorTypeSurfaces: 'exclude',
        }),
        new Promise((_, fail) =>
          setTimeout(() => fail(new Error('Tab capture not granted')), 10000),
        ),
      ]);
      if (
        s.getVideoTracks()[0].getSettings().displaySurface !== 'browser' ||
        s.getAudioTracks().length !== 1
      )
        throw Error('Missing audio tab');
      s.getVideoTracks()[0].enabled = false;
      const ac = new AudioContext({ sampleRate: 48000 });
      await ac.resume();
      const src = ac.createMediaStreamSource(new MediaStream(s.getAudioTracks()));
      const analyser = ac.createAnalyser(),
        mute = ac.createGain();
      mute.gain.value = 0;
      src.connect(analyser).connect(mute).connect(ac.destination);
      const data = new Float32Array(analyser.fftSize);
      window.peak = 0;
      window.testAudio = [ac, s, src, analyser];
      window.monitor = setInterval(() => {
        analyser.getFloatTimeDomainData(data);
        window.peak = Math.max(window.peak, ...data);
      }, 32);
    });
    await tab.bringToFront();
    await tab.screenshot({ path: path.join(out, '14-live-tab.png') });
    await tab.click('[data-id="S0"]');
    await tab.waitForFunction(() => current?.audio.currentTime > 0.2);
    await tab.keyboard.press('1');
    assert.ok(await tab.evaluate(() => records[0].voice_ms < 0));
    await tab.click('#undo');
    assert.equal(await tab.evaluate(() => records[0].voice_ms), null);
    await tab.waitForFunction(() => current.row.playback === 'ended');
    await tab.waitForTimeout(330);
    await tab.keyboard.press('1');
    await tab.keyboard.press('2');
    const peak = await listener.evaluate(async () => {
      clearInterval(window.monitor);
      for (const track of window.testAudio[1].getTracks()) track.stop();
      await window.testAudio[0].close();
      return window.peak;
    });
    console.log('S0 browser audio peak', peak);
    assert.ok(peak > 0.005, 'Tab must produce sound');
    await listener.close();
    await tab.click('[data-run=A]');
    const series = await tab
      .locator('.q:visible')
      .evaluateAll((nodes) => nodes.map((el) => el.dataset.id));
    assert.deepEqual(series, ['T1', 'P1', 'P2', 'T2', 'T3', 'T4', 'T5', 'P3', 'N1']);
    await tab.screenshot({ path: path.join(out, '15-live-series.png') });
    await tab.click('[data-id="T1"]');
    await tab.waitForFunction(() => current.audio.currentTime > 0.1);
    await tab.click('#stop');
    await tab.click('[data-id="N1"]');
    await tab.waitForFunction(() => current.row.playback === 'ended');
    assert.ok(await tab.isDisabled('#zero'));
    await tab.waitForFunction(() => !document.getElementById('zero').disabled);
    await tab.keyboard.press('0');
    await tab.click('[data-run=B]');
    assert.deepEqual(
      await tab.locator('.q:visible').evaluateAll((nodes) => nodes.map((el) => el.dataset.id)),
      series,
    );
    await tab.click('[data-id="P1"]');
    await tab.waitForFunction(() => current.audio.currentTime > 0.1);
    await tab.click('[data-run=X]');
    assert.equal(await tab.locator('.q:visible').count(), 6);
    for (const [profile, name] of [
      ['1c', '1С'],
      ['open', 'регистрации'],
      ['python', 'Python'],
    ]) {
      await tab.selectOption('#track', profile);
      assert.equal(await tab.locator('.q:visible').count(), 1);
      assert.ok((await tab.textContent('[data-id=S0]')).includes(name));
      await tab.click('[data-run=A]');
      assert.deepEqual(
        await tab.locator('.q:visible').evaluateAll((nodes) => nodes.map((el) => el.dataset.id)),
        series,
      );
    }
    for (const width of [360, 450, 720, 900, 1280]) {
      await tab.setViewportSize({ width, height: 780 });
      assert.ok(
        await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `layout ${width}`,
      );
    }
    const dl = tab.waitForEvent('download');
    await tab.click('#save');
    const download = await dl;
    assert.equal(download.suggestedFilename(), 'GPT_LIVE_TIMINGS.json');
    const report = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
    assert.deepEqual(
      report.attempts.map((r) => [r.run, r.id, r.playback]),
      [
        ['S0', 'S0', 'ended'],
        ['A', 'T1', 'stopped'],
        ['A', 'N1', 'ended'],
        ['B', 'P1', 'stopped'],
      ],
    );
    assert.ok(report.attempts.every((r) => r.track === 'python'));
    const first = report.attempts[0];
    assert.ok(first.voice_ms > 100 && first.voice_ms < 1800 && first.text_ms >= first.voice_ms);
    assert.ok(report.attempts[2].silence_5s);
    assert.deepEqual(Object.keys(first).sort(), [
      'id',
      'playback',
      'run',
      'silence_5s',
      'text_ms',
      'track',
      'voice_ms',
    ]);
    const py = path.resolve(__dirname, '../runtime/python/python.exe');
    if (fs.existsSync(py)) {
      const md = require('node:child_process').execFileSync(
        py,
        ['-X', 'utf8', path.resolve(__dirname, 'timings.py'), await download.path()],
        { windowsHide: true, encoding: 'utf8' },
      );
      assert.ok(md.includes('N1, A — подтверждены 5 секунд тишины'));
      assert.ok(md.includes('S0 и X — 1, незавершённых A/B — 2'));
      console.log('OK: real exported player journal → local Markdown timing tables');
    }
    assert.deepEqual(errors, []);
    console.log(
      'OK: 3 profiles, 39 clips decoded, browser captured audio, manual marks, stop, N1, A/B order, responsive layout, JSON, no remote requests',
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e.message.slice(0, 800));
  process.exitCode = 1;
});
