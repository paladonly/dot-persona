const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const assert = require('node:assert/strict');
async function run() {
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1270, height: 840 } });
    const failures = [];
    p.on('requestfailed', (r) => failures.push(r.url()));
    await p.goto(pathToFileURL(path.resolve(process.argv[2] || 'guide.html')).href);
    await p.screenshot({ path: 'runtime/screens/13-guide.png' });
    for (const w of [1270, 900, 450, 360]) {
      await p.setViewportSize({ width: w, height: 820 });
      const result = await p.evaluate(() => {
        for (const d of document.querySelectorAll('details')) d.open = true;
        return {
          images: [...document.images].filter((el) => el.complete && el.naturalWidth > 0).length,
          anchors: [...document.querySelectorAll('nav a')].filter((a) =>
            document.querySelector(a.hash),
          ).length,
          viewport: document.documentElement.clientWidth,
          scroll: document.documentElement.scrollWidth,
        };
      });
      console.log(w, result);
      assert(result.images === 7 && result.anchors === 4 && result.viewport === result.scroll);
    }
    assert.deepEqual(failures, []);
    console.log('OK: guide');
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
