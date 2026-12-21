import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const root = join(__dirname, '..');
export const product = 'Dot Persona';
export const smoke = process.argv.includes('--persona-smoke');
export const testing = smoke || process.argv.includes('--persona-test');
export const withoutBook = process.argv.includes('--no-book');
export const assets = join(root, 'static');
export const edition =
  process.env.DOT_PERSONA_EDITION || readFileSync(join(root, 'edition.txt'), 'ascii').trim();

export function bookArgument(argv: readonly unknown[]) {
  const index = argv.indexOf('--book');
  const file = index < 0 ? undefined : argv[index + 1];
  return typeof file === 'string' && /^[a-z]:[\\/]/i.test(file) && /\.(pdf|rar|zip)$/i.test(file)
    ? file
    : '';
}
