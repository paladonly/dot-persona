const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { base, token } = JSON.parse(fs.readFileSync(0, 'utf-8'));
const out = path.resolve('runtime/screens');
fs.mkdirSync(out, { recursive: true });
async function run() {
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    args: [
      '--disable-background-networking',
      '--mute-audio',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  const external = [],
    errors = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1270, height: 875 } });
    await ctx.route('**/*', (r) => {
      const url = r.request().url();
      if (!url.startsWith(`${base}/`)) {
        external.push(new URL(url).hostname);
        return r.abort();
      }
      return r.continue();
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(13000);
    p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript((token) => {
      window.desktop = {
        auth: async () => token,
        visit: async () => {},
        overlay: async () => {},
        keys: async () => [],
        onAction() {},
        push: (view) => (window.pip = view),
        exportDocs: () => {},
      };
    }, token);
    const button = (id) => p.getByTestId(id);
    const pick = async (name) => {
      await button('profiles').click();
      await p.locator('.profiles button').filter({ hasText: name }).first().click();
      await p.locator('.profile').filter({ hasText: name }).waitFor();
    };
    const shot = async (n) => {
      await p.locator('.toast').waitFor({ state: 'hidden', timeout: 8000 });
      await p.waitForTimeout(300);
      await p.evaluate(() => document.fonts.ready.then(() => true));
      await p.screenshot({ path: path.join(out, `${n}.png`) });
    };
    const prep = async () => {
      await button('nav-prep').click();
      await button('prepare').click();
      await p.locator('.paper').waitFor();
      await p.waitForFunction(
        () =>
          !document.querySelector('progress') &&
          document.querySelector('.paperlist h3')?.textContent === 'Материалы',
      );
    };
    await p.goto(`${base}/`);
    await p.locator('[data-testid="connect"]:enabled').waitFor();
    if (!(await p.locator('.profile').innerText()).includes('Пример · Python'))
      await pick('Пример · Python');
    await p.locator('.profile').filter({ hasText: 'Пример · Python' }).waitFor();
    await p.waitForTimeout(300);
    assert.doesNotMatch(await p.locator('body').innerText(), /1С/);
    await shot('16-python-home');
    await button('profiles').click();
    await p.locator('dialog').waitFor();
    await shot('17-role-picker');
    await p.keyboard.press('Escape');
    assert.match(await button('connect').innerText(), /Настроить Codex/);
    await button('codex').click();
    await button('connect').click();
    await button('cli-state').waitFor();
    assert.match(await button('cli-state').innerText(), /Тест/);
    await button('cli-check').click();
    await button('nav-call').click();
    await button('online').click();
    assert.match(await button('connect').innerText(), /Настроить API/);
    await button('check-audio').click();
    assert(await button('start-capture').isDisabled());
    await p.keyboard.press('Escape');
    await button('online').click();
    await prep();
    await p.locator('.paperlist button').filter({ hasText: 'Материалы по теме' }).click();
    assert.match(await p.locator('.paper').innerText(), /asyncio|FastAPI/i);
    assert.doesNotMatch(await p.locator('.paper').innerText(), /1С|1c\.ru/);
    await shot('19-python-prep');
    await pick('Пример · Продукт');
    await prep();
    assert.doesNotMatch(await p.locator('body').innerText(), /1С|FastAPI|Мария/);
    assert.equal(
      await p.locator('select[aria-label="Источник подготовки"] option[value="public"]').count(),
      0,
    );
    await button('nav-call').click();
    await p.locator('[data-testid="connect"]:enabled').waitFor();
    await button('profiles').click();
    await p.locator('dialog .primary').click();
    await p.locator('[data-testid=sample-python]').waitFor();
    assert.equal(
      await p.getByPlaceholder('Разработчик Python, дизайнер, руководитель…').inputValue(),
      '',
    );
    await shot('20-new-role');
    await button('sample-python').click();
    await p.waitForFunction(() => document.querySelector('.field input').value.includes('Python'));
    await p.locator('input[type=file]').setInputFiles({
      name: 'example.py',
      mimeType: 'text/plain',
      buffer: Buffer.from('def compute():\n    return 17\n'),
    });
    await p.locator('.file').waitFor();
    await p.getByPlaceholder('Собеседование или проект').fill('Синтетический проект');
    await button('save-profile').click();
    await p.locator('.profile').filter({ hasText: 'Синтетический проект' }).waitFor();
    await button('nav-call').click();
    await pick('Пример · 1С');
    assert.match(await p.locator('.profile').innerText(), /1С/);
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    console.log(
      'OK: Python and product samples use distinct names, Python-only materials, no 1C leakage, blank role, code import, 1C pickup. No external traffic.',
    );
  } finally {
    for (const context of browser.contexts()) await context.close();
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e.message.slice(0, 700));
  process.exitCode = 1;
});
