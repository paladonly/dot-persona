const path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
async function run() {
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1090, height: 860 } });
    const other = [],
      errors = [];
    p.on('pageerror', (e) => errors.push(e.name));
    await p.route('**/*', (r) => {
      const proto = new URL(r.request().url()).protocol;
      if (['file:', 'data:'].includes(proto)) return r.continue();
      other.push(proto);
      return r.abort();
    });
    await p.goto(pathToFileURL(path.resolve(process.argv[2])).href);
    const count = await p.locator('article').count();
    assert(count);
    assert.equal(await p.locator('small:visible,aside:visible').count(), 0);
    assert(await p.locator('#show').isDisabled());
    await p.screenshot({ path: 'runtime/screens/ballot.png' });
    for (const width of [1080, 360]) {
      await p.setViewportSize({ width, height: 820 });
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      );
    }
    for (let i = 0; i < count; i++) {
      const article = p.locator('article').nth(i);
      const pos = Number(await article.getAttribute('data-order'));
      await article.locator('input').nth(pos).check();
    }
    await p.locator('#show').click();
    await p.locator('aside').waitFor();
    assert.equal(await p.locator('input:enabled').count(), 0);
    assert((await p.locator('#score').innerText()).includes(`— ${count} и 0.`));
    const download = p.waitForEvent('download');
    await p.locator('#save').click();
    const bytes = require('node:fs').readFileSync(await (await download).path(), 'utf8');
    assert(JSON.parse(bytes).results.every((x) => x.vote === '1'));
    assert.deepEqual(errors, []);
    assert.deepEqual(other, []);
    console.log('OK: blind comparison, reveal, offline vote export, narrow and wide layouts');
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e.message.slice(0, 440));
  process.exitCode = 1;
});
