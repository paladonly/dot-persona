const SAMPLE_RATE = 48000,
  HOP_SIZE = 960,
  OVERLAP_SIZE = 576,
  SEARCH_RADIUS = 432;
const LOOKAHEAD = HOP_SIZE + OVERLAP_SIZE + SEARCH_RADIUS + 128,
  BUFFER_SIZE = 1 << 19,
  BUFFER_MASK = BUFFER_SIZE - 1;
const ramp = Float32Array.from(
  { length: OVERLAP_SIZE },
  (_, index) => (1 - Math.cos((index * Math.PI) / (OVERLAP_SIZE - 1))) / 2,
);
export type SpeechSettings = { pace?: string; sentencePause?: string };

export class SpeechPacer {
  private samples = new Float32Array(BUFFER_SIZE);
  private block = new Float32Array(HOP_SIZE);
  private tail = new Float32Array(OVERLAP_SIZE);
  private speechRate: number;
  private pauseSeconds: number;
  private writePosition = 0;
  private readPosition = 0;
  private blockIndex = HOP_SIZE;
  private tailEnergy = 0;
  private quietSamples = 0;
  private speechSamples = 0;
  private pauseApplied = false;
  private pauseSamples = 0;
  private sentenceEndings: number[] = [];
  private initialized = false;

  constructor(settings: SpeechSettings) {
    this.speechRate = settings.pace === 'slow' ? 0.83 : 1;
    this.pauseSeconds =
      settings.sentencePause === 'long' ? 0.9 : settings.sentencePause === 'short' ? 0 : 0.59;
  }

  reset() {
    this.readPosition = this.writePosition = 0;
    this.blockIndex = HOP_SIZE;
    this.quietSamples = this.pauseSamples = this.speechSamples = this.tailEnergy = 0;
    this.pauseApplied = this.initialized = false;
    this.sentenceEndings.length = 0;
    this.tail.fill(0);
  }

  sentence() {
    if (!this.pauseSeconds) return;
    const previous = this.sentenceEndings.at(-1);
    if (previous !== undefined && this.writePosition - previous < 0.35 * SAMPLE_RATE) return;
    if (this.sentenceEndings.length >= 16) this.sentenceEndings.shift();
    this.sentenceEndings.push(this.writePosition);
  }

  get buffered() {
    return Math.max(0, this.writePosition - this.readPosition - LOOKAHEAD) / SAMPLE_RATE;
  }

  private isQuiet(position: number) {
    let energy = 0;
    for (let index = 0; index < HOP_SIZE; index += 4) {
      const sample = this.samples[(position + index) & BUFFER_MASK] ?? 0;
      energy += sample * sample;
    }
    return energy < (HOP_SIZE / 4) * 0.0042 * 0.0042;
  }

  private score(position: number, offset: number) {
    let correlation = 0,
      energy = 0;
    for (let index = 0; index < OVERLAP_SIZE; index += 4) {
      const sample = this.samples[(position + index) & BUFFER_MASK] ?? 0;
      correlation += sample * (this.tail[index] ?? 0);
      energy += sample * sample;
    }

    return (
      (2 * correlation) / (energy + this.tailEnergy + 1e-10) - 0.055 * (offset / SEARCH_RADIUS) ** 2
    );
  }

  private alignWaveform(position: number) {
    if (!this.initialized || this.speechRate === 1 || this.tailEnergy < 0.00012) return position;
    let bestOffset = 0,
      quality = -2;
    for (let offset = -SEARCH_RADIUS; offset <= SEARCH_RADIUS; offset += 6) {
      const score = this.score(position + offset, offset);
      if (score > quality) {
        quality = score;
        bestOffset = offset;
      }
    }
    const coarse = bestOffset;
    for (
      let offset = Math.max(-SEARCH_RADIUS, coarse - 5);
      offset <= Math.min(SEARCH_RADIUS, coarse + 5);
      offset++
    ) {
      const score = this.score(position + offset, offset);
      if (score > quality) {
        quality = score;
        bestOffset = offset;
      }
    }
    return position + bestOffset;
  }

  private extendPause() {
    if (
      !this.pauseSeconds ||
      this.pauseApplied ||
      this.speechSamples < 0.55 * SAMPLE_RATE ||
      this.buffered > 6.5
    )
      return;
    const gapStart = this.readPosition - this.quietSamples + HOP_SIZE;
    while (
      this.sentenceEndings[0] !== undefined &&
      gapStart - this.sentenceEndings[0] > 1.45 * SAMPLE_RATE
    )
      this.sentenceEndings.shift();
    const marked =
      this.sentenceEndings[0] !== undefined &&
      gapStart - this.sentenceEndings[0] >= -0.08 * SAMPLE_RATE;
    const threshold = marked ? 0.12 : 0.29;
    if (this.quietSamples < threshold * SAMPLE_RATE) return;

    let future = this.readPosition + HOP_SIZE;
    while (
      future + HOP_SIZE <= this.writePosition &&
      future - this.readPosition < SAMPLE_RATE &&
      this.isQuiet(future)
    )
      future += HOP_SIZE;
    const gapLength = this.quietSamples + (future - this.readPosition - HOP_SIZE);
    const target = (marked ? this.pauseSeconds : this.pauseSeconds * 0.79) * SAMPLE_RATE;

    if (future + HOP_SIZE > this.writePosition && gapLength < target) return;
    this.pauseApplied = true;
    if (marked) this.sentenceEndings.shift();
    this.pauseSamples = Math.min(
      Math.round(0.78 * SAMPLE_RATE),
      Math.max(0, Math.round((target - gapLength) / HOP_SIZE) * HOP_SIZE),
    );
    if (this.pauseSamples > 0) {
      for (let index = 0; index < OVERLAP_SIZE; index++) {
        const fadeIndex = HOP_SIZE - OVERLAP_SIZE + index;
        this.block[fadeIndex] = (this.block[fadeIndex] ?? 0) * (1 - (ramp[index] ?? 0));
        this.tail[index] = 0;
      }
      this.tailEnergy = 0;
    }
  }

  private renderBlock() {
    const silent = this.isQuiet(this.readPosition);
    if (silent) this.quietSamples += HOP_SIZE;
    else {
      if (this.pauseApplied || this.quietSamples > 0.45 * SAMPLE_RATE) this.speechSamples = 0;
      this.pauseApplied = false;
      this.quietSamples = 0;
      this.speechSamples += HOP_SIZE;
    }

    if (this.quietSamples >= Math.max(0.7, this.pauseSeconds) * SAMPLE_RATE) {
      for (
        let skipped = 0;
        skipped < 16 &&
        this.writePosition - this.readPosition >= LOOKAHEAD + HOP_SIZE &&
        this.isQuiet(this.readPosition + HOP_SIZE);
        skipped++
      )
        this.readPosition += HOP_SIZE;
    }
    const position = this.alignWaveform(this.readPosition);
    let energy = 0;
    for (let index = 0; index < HOP_SIZE; index++) {
      const sample = this.samples[(position + index) & BUFFER_MASK] ?? 0;
      const blend = index < OVERLAP_SIZE && this.initialized ? (ramp[index] ?? 0) : 1;
      this.block[index] =
        blend === 1 ? sample : (this.tail[index] ?? 0) * (1 - blend) + sample * blend;
      if (index < OVERLAP_SIZE) {
        const next = this.samples[(position + HOP_SIZE + index) & BUFFER_MASK] ?? 0;
        this.tail[index] = next;
        if (index % 4 === 0) energy += next * next;
      }
    }
    this.tailEnergy = energy;
    this.initialized = true;
    if (silent) this.extendPause();

    const fraction = Math.min(1, Math.max(0, (this.buffered - 5.5) / 2.5));
    const speed = silent ? 1 : this.speechRate + (1 - this.speechRate) * fraction;
    this.readPosition += Math.round(HOP_SIZE * speed);
    this.blockIndex = 0;
  }

  process(input: Float32Array | undefined, output: Float32Array) {
    for (let index = 0; index < output.length; index++)
      this.samples[this.writePosition++ & BUFFER_MASK] = input?.[index] || 0;
    let cursor = 0;
    while (cursor < output.length) {
      if (this.blockIndex === HOP_SIZE) {
        if (this.pauseSamples > 0) {
          const size = Math.min(output.length - cursor, this.pauseSamples);
          output.fill(0, cursor, cursor + size);
          cursor += size;
          this.pauseSamples -= size;
          continue;
        }
        if (this.writePosition - this.readPosition < LOOKAHEAD) {
          output.fill(0, cursor);
          break;
        }
        this.renderBlock();
      }
      const size = Math.min(output.length - cursor, HOP_SIZE - this.blockIndex);
      for (let index = 0; index < size; index++)
        output[cursor++] = this.block[this.blockIndex++] ?? 0;
    }
  }
}
