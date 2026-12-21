import { Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { model as app } from '../state';

export function OutputTest() {
  const [busy, setBusy] = useState(false),
    player = useRef<HTMLAudioElement | null>(null);
  useEffect(
    () => () => {
      player.current?.pause();
      player.current = null;
    },
    [],
  );
  async function tone() {
    if (busy) return;
    const audioContext = new AudioContext(),
      audio = new Audio(),
      output = audioContext.createMediaStreamDestination();
    const oscillator = audioContext.createOscillator(),
      gain = audioContext.createGain();
    player.current = audio;
    setBusy(true);
    try {
      audio.srcObject = output.stream;
      if (app.prefs.device) await audio.setSinkId(app.prefs.device);
      if (player.current !== audio || !app.call.active) return;
      oscillator.connect(gain).connect(output);
      gain.gain.value = 0;
      await audioContext.resume();
      await audio.play();
      const start = audioContext.currentTime;
      oscillator.frequency.setValueAtTime(460, start);
      oscillator.frequency.setValueAtTime(610, start + 0.38);
      for (const timestamp of [start, start + 0.38]) {
        gain.gain.setValueAtTime(0, timestamp);
        gain.gain.linearRampToValueAtTime(0.047, timestamp + 0.035);
        gain.gain.linearRampToValueAtTime(0, timestamp + 0.31);
      }
      oscillator.start(start);
      oscillator.stop(start + 0.8);
      await new Promise((resolve) => setTimeout(resolve, 950));
    } catch {
      throw Error('Проверьте выбранное устройство для подсказок.');
    } finally {
      audio.pause();
      audio.srcObject = null;
      for (const track of output.stream.getTracks()) track.stop();
      await audioContext.close();
      player.current = null;
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      className="secondary"
      data-testid="output-test"
      disabled={busy}
      onClick={() => app.runSafely(tone)}
    >
      <Volume2 />
      {busy ? 'Пробный сигнал…' : 'Проверить наушники'}
    </button>
  );
}
