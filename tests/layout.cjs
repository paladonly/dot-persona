const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');
const { base, token } = JSON.parse(fs.readFileSync(0, 'utf-8'));
const screenshots = 'runtime/screens/guide';
const sizes = [
  [1300, 875],
  [900, 610],
  [1050, 680],
  [1366, 730],
];
const problems = [];

async function snapshot(page, name) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${screenshots}/${name}.png`, animations: 'disabled' });
}

async function checkLayout(page, label, dimensions) {
  for (const [width, height] of dimensions) {
    await page.setViewportSize({ width, height });
    const clipped = await page.evaluate(() => {
      const elements = document.querySelectorAll(
        'body,.workspace,.page,.chat,.rail,.panel,.memory,.pagehead,.overlay,.overlay header,.overlay footer,.transcript,.lines,.line-list,.what,.toggle,.dialogbody,.launch,.compact,.stack,.scroll,.switcher,.buttons',
      );
      return [...elements]
        .filter((element) => element.scrollWidth > element.clientWidth + 3)
        .map((element) => [
          element.className || element.tagName,
          element.scrollWidth - element.clientWidth,
        ]);
    });
    if (clipped.length) problems.push([label, width, height, clipped]);
    if (label === 'overlay') {
      const rect = await page.locator('footer').boundingBox();
      if (!rect || rect.y + rect.height > height + 1)
        problems.push(['footer', width, height, rect]);
    }
  }
  await page.setViewportSize({ width: dimensions[0][0], height: dimensions[0][1] });
}

async function preferences(page) {
  const shortcuts = page.getByRole('navigation', { name: 'Разделы настроек' });
  await shortcuts.getByRole('button', { name: 'Оформление' }).click();
  const appearance = page.getByTestId('appearance');
  assert(await appearance.evaluate((element) => document.activeElement === element));
  await page.mouse.move(0, 0);
  await page.waitForFunction(
    () => {
      const panel = document.querySelector('#settings-appearance')?.getBoundingClientRect();
      const scroll = document.querySelector('.page .scroll')?.getBoundingClientRect();
      return panel && scroll && Math.abs(panel.top - scroll.top) < 3;
    },
    null,
    { timeout: 3500 },
  );
  await snapshot(page, 'appearance');
  const preview = appearance.locator('.appearance-preview > div');
  const opacity = appearance.getByRole('slider', { name: 'Видимость оверлея' });
  await opacity.press('Home');
  assert.equal(await preview.evaluate((element) => getComputedStyle(element).opacity), '0.45');
  await appearance.getByRole('slider', { name: 'Текст в оверлее' }).press('End');
  assert.equal(
    await preview.locator('strong').evaluate((element) => getComputedStyle(element).fontSize),
    '25px',
  );
  await appearance.getByText('Показать оверлей').click();
  await appearance.getByText('Скрыть оверлей').click();
  const glass = appearance.getByRole('slider', { name: 'Прозрачность панелей' });
  await glass.press('Home');
  await page.waitForFunction(() => window.glass === 0);
  assert.equal(await page.locator('.chat').count(), 0);
  const opaque = await appearance.evaluate((element) => getComputedStyle(element).backgroundColor);
  await glass.press('End');
  await page.waitForFunction(() => window.glass === 1);
  const transparent = await appearance.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );
  assert.notEqual(opaque, transparent);
  await appearance.getByText('Сбросить').click();
  const key = page.getByLabel('API-ключ', { exact: true });
  await key.fill('synthetic-placeholder');
  await key.press('Enter');
  await page.waitForFunction(() => window.submitCount === 1);
  await page.locator('.toast button').click();
  await page.waitForTimeout(330);
  await page.reload();
  await page.waitForFunction(() => Math.abs(window.glass - 0.72) < 0.001);
}

async function showOverlay(context, state) {
  const overlay = await context.newPage();
  overlay.on('pageerror', (error) => problems.push(error.message));
  await overlay.setViewportSize({ width: 448, height: 590 });
  await overlay.addInitScript(() => {
    window.desktop = {
      command() {},
      onState(update) {
        window.show = update;
        return () => {};
      },
      onLevels(update) {
        window.levels = update;
        return () => {};
      },
    };
  });
  await overlay.goto(`${base}/?view=overlay`);
  await overlay.waitForFunction(() => window.show);
  const lines = [
    {
      who: 'guest',
      time: '14:24:46',
      text: 'А регистры накопления от регистров расчёта чем отличаются?',
    },
    {
      who: 'assistant',
      time: '14:24:49',
      text: 'Вот накладная списывает три штуки со склада. Товар и склад тут измерения, количество — ресурс. По этой паре получим остаток на дату. У оборотного регистра остатков нет. А теперь возьмём зарплату. Если сотрудник неделю был в отпуске, за какие дни начислять оклад? Тут нужны период действия и вытеснение в регистре расчёта.',
    },
  ];
  const view = {
    ...state,
    mode: 'codex',
    stage: 'listening',
    name: 'Пример · 1С',
    seconds: 136,
    meters: [0.7, 0, 0.4],
    lines,
    prefs: { ...state.prefs, source: 'windows', overlayScale: 16, quietOverlay: false },
  };
  const send = (data) => overlay.evaluate((view) => window.show(view), data);
  await send(view);
  await overlay.locator('.assistant .what').waitFor();
  await overlay.evaluate(() => window.levels([0.48, 0, 0.83]));
  await overlay.waitForFunction(() => document.querySelector('meter')?.value === 48);
  await snapshot(overlay, 'overlay');
  await checkLayout(overlay, 'overlay', [
    [448, 590],
    [348, 262],
    [415, 320],
    [900, 700],
  ]);
  await overlay.setViewportSize({ width: 348, height: 262 });
  const compact = { ...view, prefs: { ...view.prefs, compact: true, overlayScale: 25 } };
  await send(compact);
  await overlay.getByLabel('Прозрачность и размер текста').click();
  await checkLayout(overlay, 'overlay', [
    [348, 262],
    [448, 293],
  ]);
  await overlay.getByLabel('Прозрачность и размер текста').click();
  await overlay.locator('.opts').waitFor({ state: 'hidden' });
  await overlay.locator('.lines').evaluate((element) => {
    element.scrollTop = 0;
  });
  await overlay.getByText('К последней реплике').waitFor();
  await send({
    ...compact,
    lines: [...lines, { who: 'guest', time: '14:25:10', text: 'А можно ещё пример?' }],
  });
  await overlay.waitForFunction(() => document.querySelectorAll('.entry').length === 3);
  assert.equal(await overlay.locator('.lines').evaluate((element) => element.scrollTop), 0);
  await overlay.getByText('К последней реплике').click();
  await overlay.waitForFunction(() => document.querySelector('.lines')?.scrollTop > 0);
  await send({ ...view, prefs: { ...view.prefs, quietOverlay: true } });
  await overlay.waitForFunction(() => document.querySelectorAll('.entry').length === 1);
  assert.equal(await overlay.locator('.guest').count(), 0);
  await overlay.close();
}

async function run() {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    args: ['--disable-background-networking', '--disable-audio-output'],
  });
  try {
    const context = await browser.newContext({ viewport: { width: 1300, height: 875 } });
    await context.route('**/*', (route) => {
      if (route.request().url().startsWith(`${base}/`)) return route.continue();
      problems.push('external request');
      return route.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => problems.push(error.message));
    context.setDefaultTimeout(7500);
    await page.addInitScript((token) => {
      window.submitCount = 0;
      window.desktop = {
        systemAudio: true,
        auth: async () => token,
        glass: (value) => {
          window.glass = value;
        },
        pickBooks: undefined,
        keys: async () => [],
        onAction() {
          return () => {};
        },
        push(view) {
          window.view = view;
        },
        overlay: async () => {},
      };
      const send = window.fetch;
      window.fetch = async (url, params) => {
        if (url === '/api' && JSON.parse(params.body).op === 'key') {
          window.submitCount++;
          return Response.json({ ok: true });
        }
        return send(url, params);
      };
    }, token);
    await page.goto(`${base}/`);
    const find = (id) => page.getByTestId(id);
    await page.waitForSelector('[data-testid=connect]:enabled');
    await find('codex').click();
    await find('source-windows').click();
    await find('profiles').click();
    await page.locator('.profiles button').filter({ hasText: 'Пример · 1С' }).click();
    await page.locator('.profile').filter({ hasText: 'Пример · 1С' }).waitFor();
    await page.locator('dialog').waitFor({ state: 'hidden' });
    await page.mouse.move(0, 0);
    await snapshot(page, 'call');
    await checkLayout(page, 'call', sizes);
    await find('overlay').click();
    await page.waitForFunction(() => window.view);
    await showOverlay(context, await page.evaluate(() => window.view));
    await find('overlay').click();
    await find('connect').click();
    await page.locator('dialog').waitFor();
    await checkLayout(page, 'consent', sizes);
    await snapshot(page, 'consent');
    await page.keyboard.press('Escape');
    await find('nav-persona').click();
    await checkLayout(page, 'profile', sizes);
    await snapshot(page, 'profile');
    await find('profiles').click();
    await page.locator('.profiles button').filter({ hasText: 'Пример · Python' }).click();
    await page.locator('.profile').filter({ hasText: 'Пример · Python' }).waitFor();
    await find('nav-prep').click();
    await find('prepare').click();
    await page.locator('.paperlist h3').filter({ hasText: 'Материалы' }).waitFor();
    await checkLayout(page, 'prep', sizes);
    await snapshot(page, 'preparation');
    await find('nav-history').click();
    await checkLayout(page, 'history', sizes);
    await find('nav-settings').click();
    await checkLayout(page, 'settings', sizes);
    await snapshot(page, 'settings');
    await preferences(page);
    assert.deepEqual(problems, []);
    console.log(
      'OK: responsive pages, glass, keyboard, overlay meters, 25px text, scrolling, no network',
    );
  } finally {
    for (const context of browser.contexts()) await context.close();
    await browser.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
