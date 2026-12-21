import { type LiveEvent, readLiveEvent } from './protocol/events';
import { api } from './protocol/http';
import { TurnDetector } from './turns';
import type { Mode, Preferences } from './types';

export class LiveConnection {
  private peer = new RTCPeerConnection();
  private events: RTCDataChannel;
  private audioContext = new AudioContext({ sampleRate: 48000 });
  private outgoing = this.audioContext.createMediaStreamDestination();
  private sender?: AudioWorkletNode;
  private earpiece?: AudioWorkletNode;
  private spoken?: MediaStreamAudioDestinationNode;
  private remoteSink?: HTMLAudioElement;
  private muted = false;
  private readonly turns = new TurnDetector();
  private output = new Audio();
  private earlyFrames: ArrayBuffer[] = [];
  private analyzer?: AnalyserNode;
  private readonly samples = new Float32Array(512);
  private watchdog = 0;
  private stopped = false;
  private accepted = false;
  private silenceUntil = 0;
  private paused = false;
  private deadlineTimer = 0;
  private captionSources: Record<string, 'rtc' | 'cli'> = {};
  private fallbackTimers = new Set<number>();
  private readonly viaCodex: boolean;
  constructor(
    private meetingId: string,
    private settings: Preferences,
    private onEvent: (event: LiveEvent) => void,
    private onFail: (message: string) => void,
    mode: Mode = 'live',
    private epoch = 0,
  ) {
    this.viaCodex = mode === 'codex';
    const peer = this.peer;
    this.events = peer.createDataChannel('oai-events');
    this.events.onmessage = (event) => {
      if (this.stopped) return;
      const message = readLiveEvent(event.data, this.viaCodex);
      if (!message) return;
      if (this.viaCodex) {
        if ('delta' in message) {
          const role = message.type === 'session.input_transcript.delta' ? 'user' : 'assistant';
          if (!this.paused && this.captionSources[role] !== 'cli') {
            this.captionSources[role] = 'rtc';
            this.deliver(message);
          }
          return;
        }
        if (message.type === 'session.context.appended') this.onEvent({ type: 'context.received' });
      }
      if (message.type === 'session.started') {
        this.accepted = true;
        window.clearTimeout(this.watchdog);
      }
      if (message.type === 'session.closed') {
        this.onFail('Голосовая сессия завершена.');
        return;
      }
      if (message.type === 'error' && !this.accepted) {
        this.onFail('GPT-Live отклонил сессию. Проверьте доступ к модели.');
        return;
      }
      if (!this.paused || !('delta' in message)) this.deliver(message);
    };
    this.events.onclose = () => {
      if (!this.stopped) this.onFail('Связь с GPT-Live прервана. Автопереподключение выключено.');
    };
    peer.onconnectionstatechange = () => {
      if (!this.stopped && ['failed', 'closed'].includes(peer.connectionState))
        this.onFail('Голосовое соединение потеряно.');
    };
    peer.ontrack = async (event) => {
      if (this.stopped) return;
      const stream = new MediaStream([event.track]);
      this.output.volume = 0;
      try {
        if (this.settings.device) {
          if (!this.output.setSinkId) throw Error('Missing audio output');
          await this.output.setSinkId(this.settings.device);
        }
        if (this.stopped) return;
        const source = this.audioContext.createMediaStreamSource(stream);
        this.analyzer = this.audioContext.createAnalyser();
        this.analyzer.fftSize = this.samples.length;
        if (this.settings.pace === 'slow' || this.settings.sentencePause !== 'short') {
          const sink = new Audio();
          this.remoteSink = sink;
          sink.muted = true;
          sink.volume = 0;
          sink.srcObject = stream;
          await sink.play();
          if (this.stopped) return;
          const voice = new AudioWorkletNode(this.audioContext, 'earpiece', {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            channelCount: 1,
            channelCountMode: 'explicit',
            outputChannelCount: [1],
            processorOptions: {
              pace: this.settings.pace,
              sentencePause: this.settings.sentencePause,
            },
          });
          this.earpiece = voice;
          const processed = this.audioContext.createMediaStreamDestination();
          this.spoken = processed;
          processed.channelCount = 1;
          source.connect(voice);
          voice.connect(processed);
          voice.connect(this.analyzer);
          voice.onprocessorerror = () => {
            if (!this.stopped) this.onFail('Сбой воспроизведения. Перезапустите разговор.');
          };
          this.output.srcObject = processed.stream;
          this.muted = false;
        } else {
          source.connect(this.analyzer);
          this.output.srcObject = stream;
        }
        this.syncVolume();
        await this.output.play();
      } catch {
        if (!this.stopped) this.onFail('Проверьте выбранное устройство для подсказок.');
      }
    };
  }
  private deliver(message: LiveEvent) {
    const cue = this.turns.accept(message);
    if (cue) this.earpiece?.port.postMessage(cue);
    this.onEvent(message);
  }

  caption(role: 'user' | 'assistant', delta: string) {
    if (
      !this.viaCodex ||
      this.stopped ||
      this.paused ||
      this.captionSources[role] === 'rtc' ||
      !delta
    )
      return;
    const timestamp = performance.now();
    const emit = () => {
      if (this.stopped || this.paused || this.captionSources[role] === 'rtc') return;
      this.captionSources[role] = 'cli';
      this.deliver({
        type:
          role === 'user' ? 'session.input_transcript.delta' : 'session.output_transcript.delta',
        delta,
        start_ms: timestamp,
        end_ms: timestamp,
      });
    };
    const timer = window.setTimeout(() => {
      this.fallbackTimers.delete(timer);
      emit();
    }, 180);
    this.fallbackTimers.add(timer);
  }
  private resetPending() {
    for (const timer of this.fallbackTimers) clearTimeout(timer);
    this.fallbackTimers.clear();
  }
  meter() {
    if (!this.analyzer || this.output.paused || !this.output.volume) return 0;
    this.analyzer.getFloatTimeDomainData(this.samples);
    return Math.min(
      1,
      Math.sqrt(this.samples.reduce((sum, value) => sum + value * value, 0) / this.samples.length) *
        8,
    );
  }

  private syncVolume() {
    const muted =
      this.settings.mute ||
      this.paused ||
      performance.now() < this.silenceUntil ||
      !this.settings.volume;
    if (muted !== this.muted) {
      this.muted = muted;
      this.earpiece?.port.postMessage(muted);
    }
    this.output.volume = muted ? 0 : this.settings.volume;
  }
  configure(preferences: Preferences) {
    this.settings = preferences;
    this.syncVolume();
  }
  pause(paused: boolean) {
    this.paused = paused;
    this.earlyFrames = [];
    this.resetPending();
    this.turns.reset();
    this.sender?.port.postMessage(null);
    if (paused) this.silenceUntil = 0;
    this.syncVolume();
  }
  cut() {
    this.silenceUntil = performance.now() + 3800;
    this.syncVolume();
    setTimeout(() => this.syncVolume(), 3900);
  }
  frame(data: ArrayBuffer) {
    if (this.stopped || this.paused || (this.viaCodex && !this.accepted)) return;
    if (!this.sender) {
      if (this.earlyFrames.length < 30) this.earlyFrames.push(data);
      return;
    }
    this.sender.port.postMessage(data, [data]);
  }
  async start() {
    await this.audioContext.audioWorklet.addModule('/input.js');
    if (this.stopped) return;
    await this.audioContext.resume();
    const peer = this.peer;
    this.sender = new AudioWorkletNode(this.audioContext, 'outgoing', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    this.sender.connect(this.outgoing);
    for (const frame of this.earlyFrames) this.frame(frame);
    this.earlyFrames = [];
    const track = this.outgoing.stream.getAudioTracks()[0];
    if (!track) throw Error('Не удалось создать канал для звука звонка.');
    peer.addTrack(track, this.outgoing.stream);
    await peer.setLocalDescription(await peer.createOffer());
    const start = Date.now();
    while (peer.iceGatheringState !== 'complete') {
      if (this.stopped) return;
      if (Date.now() - start > 10000) throw Error('Нет готового соединения WebRTC.');
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    if (this.stopped) return;
    this.watchdog = window.setTimeout(
      () => this.onFail('GPT-Live не подтвердил запуск. Сессия закрыта.'),
      this.viaCodex ? 75000 : 32000,
    );
    this.deadlineTimer = window.setTimeout(
      () => this.onFail('Лимит времени достигнут.'),
      this.settings.minutes * 60000,
    );
    const sdp = peer.localDescription?.sdp;
    if (!sdp) throw Error('Не удалось подготовить голосовое соединение.');
    const result = await api('live', { id: this.meetingId, sdp, epoch: this.epoch });
    if (!this.stopped) await peer.setRemoteDescription({ type: 'answer', sdp: result.sdp });
  }
  fact(text: string) {
    if (
      !this.viaCodex &&
      !this.stopped &&
      !this.paused &&
      this.accepted &&
      this.events.readyState === 'open'
    ) {
      this.events.send(
        JSON.stringify({
          type: 'session.thinking.append',
          event_id: crypto.randomUUID(),
          delegation_id: null,
          content: text.slice(0, 1400),
        }),
      );
      return true;
    }
    return false;
  }
  close() {
    if (this.stopped) return;
    this.stopped = true;
    this.resetPending();
    this.output.pause();
    this.output.srcObject = null;
    if (this.remoteSink) {
      this.remoteSink.pause();
      this.remoteSink.srcObject = null;
    }
    clearTimeout(this.watchdog);
    clearTimeout(this.deadlineTimer);
    this.sender?.disconnect();
    this.earpiece?.disconnect();
    for (const track of this.spoken?.stream.getTracks() ?? []) track.stop();
    for (const track of this.outgoing.stream.getTracks()) track.stop();
    this.audioContext.close().catch(() => {});
    if (!this.viaCodex && this.events.readyState === 'open') {
      this.events.onmessage = (event) => {
        if (readLiveEvent(event.data, false)?.type === 'session.closed') this.peer.close();
      };
      this.events.send(JSON.stringify({ type: 'session.close' }));
      setTimeout(() => this.peer.close(), 2500);
    } else this.peer.close();
  }
}
