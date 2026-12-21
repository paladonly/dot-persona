const path = require('node:path');
const fs = require('node:fs');
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
module.exports = async function smoke(win, getOverlay, root, app) {
  const out = path.join(root, 'runtime', 'screens');
  fs.mkdirSync(out, { recursive: true });
  const issues = [];
  win.webContents.on('console-message', (details) => {
    if (details.level === 'error') {
      issues.push(details.message);
      console.log('error', details.message);
    }
  });
  const run = (s, w = win) => w.webContents.executeJavaScript(s, true);
  const wait = async (s, ms = 12000, w = win) => {
    const start = Date.now();
    while (Date.now() - start < ms) {
      if (await run(`Boolean(${s})`, w)) return;
      await nap(90);
    }
    throw Error(`Timeout ${s}: ${String(await run('document.body.innerText', w)).slice(0, 800)}`);
  };
  const test = (x) => `document.querySelector('[data-testid="${x}"]')`;
  const click = async (x) => {
    await wait(`${test(x)} && !${test(x)}.disabled`);
    await run(`${test(x)}.click()`);
    await nap(110);
  };
  const shot = async (name, w = win) => {
    await w.webContents.insertCSS('*{transition:none!important}');
    await run('document.fonts.ready.then(()=>true)', w);
    w.webContents.invalidate();
    await nap(name === '07-dialogue' || name === '09-mini' ? 1250 : 270);
    const bmp = await w.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true });
    const data = bmp.toPNG();
    if (!data.length) throw Error('Empty image');
    fs.writeFileSync(path.join(out, `${name}.png`), data);
  };
  try {
    await wait(`${test('connect')} && !${test('connect')}.disabled`, 55000);
    const edition =
      process.env.DOT_PERSONA_EDITION ||
      fs.readFileSync(path.join(root, 'edition.txt'), 'ascii').trim();
    const activeProvider = edition === 'api' ? 'online' : 'codex';
    await wait(`${test(activeProvider)}.getAttribute("aria-pressed")==="true"`);
    if (process.argv.includes('--no-book')) {
      if (await run(`!!${test('book-bar')}`)) throw Error('Book unexpectedly present at startup');
      await click('nav-settings');
      await wait(test('bank-panel'));
      const label = await run(`${test('bank-panel')}.querySelector(".chip").innerText`);
      const expected = { python: 'Python', '1c': '1С' }[edition] || 'RAG';
      if (label !== expected) throw Error(`Incorrect bank ${label} in ${edition}`);
      if (await run(`!!${test('book-panel')}`)) throw Error('Book unexpectedly available');
      await wait(
        test('pace') +
          '.value==="slow" && ' +
          test('sentence-pause') +
          '.value==="medium" && ' +
          test('fillers') +
          '.value==="casual"',
      );
      await click('nav-call');
      console.log('OK: no book, voice preferences, edition', edition);
    }
    if (process.argv.includes('--book')) {
      await wait('document.querySelector(".profile").innerText.includes("Пример · 1С")');
      await wait(`${test('book-bar')} && ${test('book-bar')}.querySelector("progress")`, 15000);
      await shot('00-import');
      await wait(test('book-open'), 145000);
      await shot('00-ready');
      await click('book-open');
      await click('book-probe');
      await wait(`${test('book-result')}?.querySelectorAll(".passage").length===2`);
      await run('document.querySelector("dialog .square").click()');
      console.log('OK: startup book, progress, two volumes, offline search');
    }
    await click('profiles');
    await wait(
      'Array.from(document.querySelectorAll(".profiles button")).some(b=>b.innerText.includes("Пример · 1С"))',
    );
    await run(
      'Array.from(document.querySelectorAll(".profiles button")).find(b=>b.innerText.includes("Пример · 1С")).click()',
    );
    await wait('document.querySelector(".profile").innerText.includes("Пример · 1С")');
    console.log('ready');
    await wait('!document.querySelector("dialog")');
    await shot('01-call');
    win.setSize(928, 633);
    await shot('02-small');
    win.setSize(1300, 875);
    await click('nav-persona');
    await shot('03-profile');
    await click('nav-prep');
    await click('prepare');
    await wait('document.querySelector(".paper")');
    await shot('04-preparation');
    console.log('prepared');
    await click('nav-settings');
    await shot('05-settings');
    await click('nav-call');
    await click('check');
    await click('connect');
    await wait('document.querySelector("dialog")');
    if (!(await run(`${test('start-capture')}.disabled`))) throw Error('No consent gate');
    await shot('06-consent');
    await run('document.querySelector("dialog .square").click()');
    await click('overlay');
    for (let i = 0; i < 80 && !getOverlay(); i++) await nap(100);
    const floating = getOverlay();
    if (!floating?.isAlwaysOnTop()) throw Error('no always-on-top');
    await wait('document.querySelector(".overlay footer")', 7000, floating);
    await shot('08-overlay', floating);
    await run(
      "window.desktop.command('scale',21);window.desktop.command('alpha',.83);window.desktop.command('quiet',true);window.desktop.command('compact',true)",
      floating,
    );
    await wait(
      'document.querySelector(".overlay.small")?.style.getPropertyValue("--chat")==="21px"',
      6000,
      floating,
    );
    await wait(
      'document.querySelector(".overlay footer button[aria-pressed=true]")',
      4000,
      floating,
    );
    if (Math.abs(floating.getOpacity() - 0.83) > 0.025 || floating.getSize()[1] > 305)
      throw Error('Overlay appearance did not apply');
    await click('overlay');
    await wait('document.querySelector("[data-testid=overlay]").innerText.includes("Показать")');
    await click('overlay');
    for (let i = 0; i < 80 && (!getOverlay() || getOverlay() === floating); i++) await nap(100);
    const mini = getOverlay();
    await wait(
      'document.querySelector(".overlay.small")?.style.getPropertyValue("--chat")==="21px"',
      6500,
      mini,
    );
    if (Math.abs(mini.getOpacity() - 0.83) > 0.025 || mini.getSize()[1] > 305)
      throw Error('Overlay appearance lost');
    mini.setSize(348, 262);
    await shot('09-mini', mini);
    await run(
      "window.desktop.command('scale',16);window.desktop.command('alpha',.96);window.desktop.command('quiet',false);window.desktop.command('compact',false)",
      mini,
    );
    await nap(280);
    await click('overlay');
    await click('online');
    await click('connect');
    await wait('document.querySelector("input[type=password]")');
    if (!(await run('document.body.innerText.includes("OpenAI API")')))
      throw Error('Missing API settings');
    await click('nav-persona');
    await click('profiles');
    await wait('document.querySelector("dialog .primary")');
    await run('document.querySelector("dialog .primary").click()');
    await wait('document.querySelector(".field input")?.value===""');
    await run(
      '(()=>{const input=document.querySelector(".field input");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,"Тестовая персона");input.dispatchEvent(new Event("input",{bubbles:true}))})()',
    );
    await run(
      '(()=>{const d=new DataTransfer();d.items.add(new File(["Проект Альфа. Ирина отвечает за данные."],"resume.txt",{type:"text/plain"}));const f=document.querySelector("input[type=file]");f.files=d.files;f.dispatchEvent(new Event("change",{bubbles:true}))})()',
    );
    await wait('document.querySelector(".file")');
    await run('document.querySelector(".file .check input").click()');
    await click('save-profile');
    await wait(
      'document.querySelector(".profile").innerText.includes("Тестовая") && document.querySelector(".file .check input").checked',
    );
    await click('nav-history');
    await wait('document.body.innerText.includes("Пока нет сохранённых")');
    await click('profiles');
    await wait('document.querySelector(".profiles")');
    await run(
      'Array.from(document.querySelectorAll(".profiles button")).find(b=>b.innerText.includes("Пример · 1С")).click()',
    );
    await wait('document.querySelector(".profile").innerText.includes("Пример · 1С")');
    if (issues.length) throw Error(issues.join(','));
    console.log(
      'OK: desktop, overlay, index, audio check consent, Live key gate, resume import, profile isolation',
    );
    app.quit();
  } catch (e) {
    console.error(String(e));
    await shot('failure').catch(() => {});
    process.exitCode = 2;
    app.quit();
  }
};
