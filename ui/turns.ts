import type { LiveEvent } from './protocol/events';

const acknowledgment = /^(угу|ага|м+|хм+|да|ну|а|так|вот|понятно|хорошо|ок)$/u;
export type PlaybackCue = 'sentence' | 'interrupt';

export class TurnDetector {
  private lastGuestAt = 0;
  private lastAnswerAt = 0;
  private awaitingWord = false;

  reset() {
    this.awaitingWord = false;
    this.lastGuestAt = 0;
    this.lastAnswerAt = 0;
  }

  accept(event: LiveEvent, timestamp = performance.now()): PlaybackCue | undefined {
    switch (event.type) {
      case 'session.output_transcript.delta':
        this.lastAnswerAt = timestamp;
        return /[.!?…](?!\d)/u.test(event.delta) ? 'sentence' : undefined;
      case 'session.input_transcript.delta':
        return this.detectFollowUp(event.delta, timestamp);
      case 'session.output_audio_buffer.cleared':
      case 'output_audio_buffer.cleared':
        this.reset();
        return 'interrupt';
      default:
        return;
    }
  }

  private detectFollowUp(fragment: string, timestamp: number) {
    const words = fragment.toLowerCase().match(/[\p{L}\p{N}]+/gu);
    if (!words) return;
    if (this.lastAnswerAt > this.lastGuestAt && timestamp - this.lastGuestAt > 1200)
      this.awaitingWord = true;
    this.lastGuestAt = timestamp;
    if (!this.awaitingWord || words.every((word) => acknowledgment.test(word))) return;
    this.awaitingWord = false;
    return 'interrupt' as const;
  }
}
