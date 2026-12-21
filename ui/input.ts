import { SpeechPacer, type SpeechSettings } from './speech';

declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor<Options>(
  name: string,
  processor: new (options: Options) => AudioWorkletProcessor,
): void;

const FRAME_SIZE = 1536;
const QUEUE_LIMIT = 8;
type AudioBus = Float32Array[][];

class Probe extends AudioWorkletProcessor {
  private samples = new Int16Array(FRAME_SIZE);
  private cursor = 0;
  private energy = 0;

  process(inputs: AudioBus) {
    const left = inputs[0]?.[0];
    const right = inputs[0]?.[1];
    if (!left) return true;
    for (let index = 0; index < left.length; index++) {
      const sample = left[index] ?? 0;
      const mono = right ? (sample + (right[index] ?? 0)) / 2 : sample;
      const value = Math.max(-1, Math.min(1, mono));
      this.samples[this.cursor++] = value * 32767;
      this.energy += value * value;
      if (this.cursor === FRAME_SIZE) this.publish();
    }
    return true;
  }
  private publish() {
    const pcm = this.samples.buffer;
    const level = Math.min(1, Math.sqrt(this.energy / FRAME_SIZE) * 7);
    this.port.postMessage({ pcm, level }, [pcm]);
    this.samples = new Int16Array(FRAME_SIZE);
    this.cursor = 0;
    this.energy = 0;
  }
}

class OutgoingStream extends AudioWorkletProcessor {
  private queue: Int16Array[] = [];
  private offset = 0;
  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent<ArrayBuffer | null>) => {
      if (!data) {
        this.queue.length = 0;
        this.offset = 0;
        return;
      }
      if (!data.byteLength || data.byteLength % Int16Array.BYTES_PER_ELEMENT) return;
      this.queue.push(new Int16Array(data));
      if (this.queue.length > QUEUE_LIMIT) {
        this.queue.shift();
        this.offset = 0;
      }
    };
  }
  process(_inputs: AudioBus, outputs: AudioBus) {
    const channels = outputs[0];
    const mono = channels?.[0];
    if (!mono || !channels) return true;
    for (let index = 0; index < mono.length; index++) {
      const frame = this.queue[0];
      if (!frame) break;
      mono[index] = (frame[this.offset++] ?? 0) / 32768;
      if (this.offset >= frame.length) {
        this.offset = 0;
        this.queue.shift();
      }
    }
    for (let index = 1; index < channels.length; index++) channels[index]?.set(mono);
    return true;
  }
}

class Earpiece extends AudioWorkletProcessor {
  private readonly voice: SpeechPacer;
  private muted = false;
  constructor({ processorOptions }: { processorOptions: SpeechSettings }) {
    super();
    this.voice = new SpeechPacer(processorOptions);
    this.port.onmessage = ({ data }: MessageEvent<boolean | 'sentence' | 'interrupt'>) => {
      if (data === 'sentence') this.voice.sentence();
      if (data === 'interrupt' && !this.muted && this.voice.buffered > 0.15) this.voice.reset();
      if (typeof data === 'boolean') {
        this.muted = data;
        this.voice.reset();
      }
    };
  }
  process(inputs: AudioBus, outputs: AudioBus) {
    const channel = outputs[0]?.[0];
    if (!this.muted && channel) this.voice.process(inputs[0]?.[0], channel);
    return true;
  }
}

registerProcessor('probe', Probe);
registerProcessor('outgoing', OutgoingStream);
registerProcessor('earpiece', Earpiece);
