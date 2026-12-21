import { joinCaption } from './captions';
import type { Caption } from './protocol/events';
import type { MeetingCommand } from './protocol/socket';

type Probe = Extract<MeetingCommand, { op: 'probe' }>;

export class QuestionSearch {
  private previousEnd = 0;
  private timer?: number;
  private question = '';
  sequence = 0;
  turn = 0;

  get constrained() {
    return /нельзя|без |не |запрет|только |если |вместо|исключ/i.test(this.question);
  }

  clear() {
    window.clearTimeout(this.timer);
    this.sequence++;
    this.turn++;
    this.question = '';
    this.previousEnd = 0;
  }

  reset() {
    this.clear();
    this.turn = 0;
    this.sequence = 0;
  }

  append(caption: Caption, bankEnabled: boolean, request: (probe: Probe) => void) {
    const { delta, start_ms: start, end_ms: end } = caption;
    const newQuestion =
      !this.question || !joinCaption(start - this.previousEnd, delta) || this.question.length > 900;
    if (newQuestion) this.clear();
    this.question += delta;
    this.previousEnd = end;
    if (this.question.trim().length > (bankEnabled ? 2 : 8)) {
      window.clearTimeout(this.timer);
      const seq = ++this.sequence;
      this.timer = window.setTimeout(() => {
        if (seq === this.sequence)
          request({ op: 'probe', text: this.question.slice(-700), seq, turn: this.turn });
      }, 110);
    }
    return newQuestion;
  }
}
