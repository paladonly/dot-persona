import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { app, type BrowserWindow, dialog, shell } from 'electron';
import { root, testing, withoutBook } from './config';
import { permittedLink } from './links';

export async function chooseBooks(main: BrowserWindow) {
  if (withoutBook || testing) return [];
  const { canceled, filePaths } = await dialog.showOpenDialog(main, {
    title: 'Книга 1С · один архив или один–два тома PDF',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Книга 1С', extensions: ['pdf', 'rar', 'zip'] }],
  });
  if (canceled) return [];
  if (
    filePaths.length < 1 ||
    filePaths.length > 2 ||
    (filePaths.length === 2 && !filePaths.every((filename) => /\.pdf$/i.test(filename)))
  )
    throw Error('Выберите один архив или два тома PDF.');
  return filePaths;
}

export async function openGuide() {
  if (testing) return;
  const guide = app.isPackaged
    ? join(dirname(process.execPath), 'Как пользоваться.html')
    : join(root, 'guide.html');
  if (!existsSync(guide)) throw Error('Руководство недоступно.');
  if (await shell.openPath(guide)) throw Error('Не удалось открыть руководство.');
}

export async function visit(address: string, origin: string) {
  const url = new URL(address);
  if (!permittedLink(url, origin)) throw Error('Адрес вне списка разрешённых источников.');
  if (!testing) await shell.openExternal(url.href);
}

export async function exportNotes(main: BrowserWindow, documents: Record<string, string>) {
  if (testing) return '';
  const { canceled, filePaths } = await dialog.showOpenDialog(main, {
    title: 'Куда сохранить открытые копии материалов',
    properties: ['openDirectory', 'createDirectory'],
  });
  const folder = filePaths[0];
  if (canceled || !folder) return '';
  const date = new Date().toISOString().slice(0, 10);
  const destination = join(folder, `Dot Persona ${date} ${randomBytes(3).toString('hex')}`);
  await mkdir(destination);
  for (const [name, text] of Object.entries(documents).slice(0, 25)) {
    if (!/^[А-Яа-яЁё\w .·-]+\.md$/.test(name) || typeof text !== 'string') continue;
    await writeFile(join(destination, name), text, { encoding: 'utf8', flag: 'wx' });
  }
  await shell.openPath(destination);
  return destination;
}
