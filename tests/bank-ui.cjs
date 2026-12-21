const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');
const { base, token, pack } = JSON.parse(fs.readFileSync(0, 'utf-8'));
const pairs = require(`../banks/${pack}/bank_cases.json`);
const name = pack === '1c' ? '1С' : 'Python';
async function run() {
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1250, height: 875 } });
    const other = [],
      errors = [],
      operations = [];
    p.on('pageerror', (e) => errors.push(e.name));
    await p.route('**/*', (r) => {
      const url = r.request().url();
      if (!url.startsWith(`${base}/`)) {
        other.push(true);
        return r.abort();
      }
      if (url === `${base}/api`) operations.push(JSON.parse(r.request().postData()).op);
      return r.continue();
    });
    await p.addInitScript((token) => {
      window.desktop = {
        auth: async () => token,
        onAction() {},
        keys: async () => [],
        visit: async (url) => (window.url = url),
      };
    }, token);
    const btn = (id) => p.getByTestId(id);
    const pick = async (n) => {
      await btn('profiles').click();
      await p
        .locator('.profiles button')
        .filter({ hasText: `Пример · ${n}` })
        .click();
      await p
        .locator('.profile')
        .filter({ hasText: `Пример · ${n}` })
        .waitFor();
    };
    await p.goto(`${base}/`);
    await p.locator('[data-testid="connect"]:enabled').waitFor();
    await pick(name);
    const bank = p
      .locator('.memory .toggle')
      .filter({ hasText: 'Банк вопросов' })
      .getByRole('switch');
    assert(await bank.isChecked());
    await bank.click();
    assert(
      await p
        .locator('.memory .toggle')
        .filter({ hasText: 'Учитывать опыт' })
        .getByRole('switch')
        .isChecked(),
    );
    await btn('nav-settings').click();
    await btn('bank-panel').scrollIntoViewIfNeeded();
    const field = p.getByPlaceholder('Введите свой технический вопрос');
    await field.fill('Добрый вечер, как прошли выходные?');
    await btn('bank-probe').click();
    await btn('bank-result').filter({ hasText: 'Нет уверенного' }).waitFor();
    await field.fill(pairs.find((q) => q[0])[1]);
    await btn('bank-probe').click();
    await btn('bank-result').filter({ hasText: 'Границы применения' }).waitFor();
    await btn('bank-panel').scrollIntoViewIfNeeded();
    await p.waitForTimeout(140);
    await p.screenshot({ path: `runtime/screens/bank-${pack}.png` });
    await btn('bank-result').getByText('Документация').click();
    assert.match(await p.evaluate(() => window.url), /^https:\/\//);
    await btn('bank-panel').getByRole('switch').click();
    await btn('nav-call').click();
    assert(await bank.isChecked());
    await btn('codex').click();
    assert.match(await btn('connect').innerText(), /Подключить вкладку/);
    await btn('connect').click();
    await p
      .locator('dialog')
      .getByText(/отдельно от резюме/)
      .waitFor();
    assert(await btn('start-capture').isDisabled());
    await p.keyboard.press('Escape');
    await pick('Продукт');
    assert.equal(await bank.count(), 0);
    assert.deepEqual(errors, []);
    assert.deepEqual(other, []);
    assert(!operations.some((x) => ['live', 'begin', 'prepare'].includes(x)));
    console.log(
      'OK: bank inspection, opt-out, consent and profile isolation, zero external requests',
    );
  } finally {
    for (const context of browser.contexts()) await context.close();
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e.message.slice(0, 480));
  process.exitCode = 1;
});
