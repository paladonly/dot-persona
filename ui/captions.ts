import type { Caption } from './protocol/events';
import { type Line, now } from './types';
export function joinCaption(gap: number, part: string) {
  return gap < 950 || (gap < 2500 && /^\s*[,.;:!?…]/.test(part));
}
export function addDelta(lines: Line[], caption: Caption) {
  const who = caption.type === 'session.input_transcript.delta' ? 'guest' : 'assistant';
  const updated = [...lines];
  let index = updated.length - 1;
  while (index >= 0 && updated[index]?.who !== who) index--;
  const previous = updated[index];
  if (
    previous &&
    previous.end !== undefined &&
    joinCaption(caption.start_ms - previous.end, caption.delta) &&
    previous.text.length < 760
  ) {
    const gap =
      (/[а-яё][.!?…]$/u.test(previous.text) && /^[А-ЯЁ]/u.test(caption.delta)) ||
      (/[,;:!?…]$/u.test(previous.text) && /^[А-Яа-яЁё]/u.test(caption.delta))
        ? ' '
        : '';
    updated[index] = {
      ...previous,
      text: (previous.text + gap + caption.delta).replace(/ +([,.;:!?…])/g, '$1'),
      end: caption.end_ms,
    };
  } else {
    const text = caption.delta.replace(/^\s*[,.;:!?…]+\s*/, '').trimStart();
    if (text)
      updated.push({ who, text, time: now(), start: caption.start_ms, end: caption.end_ms });
  }
  return updated.slice(-800);
}
