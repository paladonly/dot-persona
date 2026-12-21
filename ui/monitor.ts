import { useSyncExternalStore } from 'react';
import type { Meter } from './types';

const INPUT_EXPIRY_MS = 190;

class AudioMonitor {
  private levels: Meter = [0, 0, 0];
  private input: [number, number] = [0, 0];
  private received: [number, number] = [0, 0];
  private listeners = new Set<() => void>();

  snapshot = () => this.levels;
  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => {
      this.listeners.delete(notify);
    };
  };
  inputLevel(channel: 1 | 2, value: number, now = performance.now()) {
    this.received[channel - 1] = now;
    this.input[channel - 1] = value;
  }
  refresh(output: number, now: number) {
    const [guest, microphone] = this.input;
    return this.update([
      now - this.received[0] > INPUT_EXPIRY_MS ? 0 : guest,
      now - this.received[1] > INPUT_EXPIRY_MS ? 0 : microphone,
      output,
    ]);
  }
  reset() {
    this.input = [0, 0];
    this.update([0, 0, 0]);
  }
  update = (next: Meter) => {
    if (this.levels.every((level, index) => level === next[index])) return false;
    this.levels = next;
    for (const notify of this.listeners) notify();
    return true;
  };
}

export const monitor = new AudioMonitor();
export const useLevels = () => useSyncExternalStore(monitor.subscribe, monitor.snapshot);
