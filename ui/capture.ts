import './capture.css';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const pairing = location.hash.substring(1);
history.replaceState(null, '', location.pathname);
const socket = new WebSocket(`ws://${location.host}/join`);
const startButton = $<HTMLButtonElement>('start'),
  microphoneToggle = $<HTMLInputElement>('mic'),
  deviceSelect = $<HTMLSelectElement>('device');
let active = false,
  paused = false,
  done = false,
  audioContext: AudioContext | undefined;
let streams: MediaStream[] = [];
let nodes: AudioNode[] = [];
function releaseMedia() {
  for (const stream of streams) {
    for (const track of stream.getTracks()) track.stop();
  }
  for (const node of nodes) node.disconnect();
  audioContext?.close().catch(() => {});
  audioContext = undefined;
  streams = [];
  nodes = [];
}
function finish(message = 'Звук больше не передаётся. Можно закрыть эту вкладку.') {
  if (done) return;
  done = true;
  active = false;
  releaseMedia();
  if (socket.readyState === 1) socket.send(JSON.stringify({ op: 'finish' }));
  socket.close();
  $('badge').textContent = 'Отключено';
  $('badge').className = '';
  $('title').textContent = 'Захват остановлен';
  $('info').textContent = message;
  for (const id of ['finish', 'setup', 'meters', 'bottom']) $(id).hidden = true;
}
function audioTrack(stream: MediaStream) {
  const connectInput = stream.getAudioTracks()[0];
  if (!connectInput) throw Error('Аудиоканал недоступен. Выберите источник ещё раз.');
  return connectInput;
}
function connectInput(context: AudioContext, stream: MediaStream, channel: 1 | 2) {
  const input = context.createMediaStreamSource(new MediaStream([audioTrack(stream)]));
  const processor = new AudioWorkletNode(context, 'probe');
  const silentOutput = context.createGain();
  silentOutput.gain.value = 0;
  input.connect(processor).connect(silentOutput).connect(context.destination);
  nodes.push(input, processor, silentOutput);
  processor.port.onmessage = ({ data }) => {
    if (!active || paused || socket.readyState !== 1) return;
    if (socket.bufferedAmount > 300000) {
      finish('Нет связи с приложением. Звук отключён.');
      return;
    }
    const packet = new Uint8Array(data.pcm.byteLength + 1);
    packet[0] = channel;
    packet.set(new Uint8Array(data.pcm), 1);
    socket.send(packet);
    $<HTMLMeterElement>(channel === 1 ? 'guestLevel' : 'myLevel').value = data.level;
  };
}
async function enumerateMicrophones() {
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  for (const input of devices.filter(
    (device) => device.kind === 'audioinput' && device.deviceId && device.deviceId !== 'default',
  )) {
    deviceSelect.add(
      new Option(input.label || `Микрофон ${deviceSelect.options.length}`, input.deviceId),
    );
  }
}
microphoneToggle.onchange = () => (deviceSelect.hidden = !microphoneToggle.checked);
socket.onopen = () => socket.send(JSON.stringify({ token: pairing }));
socket.onclose = () =>
  finish(
    'Приложение отключено или ссылка уже использована. Запустите новое подключение в Dot Persona.',
  );
socket.onmessage = (event) => {
  const message = JSON.parse(event.data);
  if (message.type === 'paired') {
    $('badge').textContent = message.codex
      ? 'Codex Live'
      : message.live
        ? 'GPT-Live'
        : 'Проверка звука';
    $('privacy').textContent = message.live
      ? (message.codex
          ? 'Звук вкладки передаётся в OpenAI через Codex по подписке. '
          : 'Звук вкладки идёт в OpenAI API. ') +
        (message.transcribe
          ? 'При включении микрофон отдельно передаётся в OpenAI для расшифровки.'
          : 'Микрофон нужен только для индикатора. Ваша речь не заглушает подсказку.') +
        ' Используйте наушники.'
      : 'Проверка индикаторов без передачи в OpenAI. Расшифровка и подсказки отключены.';
    microphoneToggle.checked = !!message.transcribe;
    deviceSelect.hidden = !microphoneToggle.checked;
    startButton.disabled = false;
    enumerateMicrophones();
  }
  if (message.type === 'finish') finish();
  if (message.type === 'pause') {
    paused = message.paused;
    for (const stream of streams) {
      for (const track of stream.getAudioTracks()) track.enabled = !paused;
    }
    $('badge').textContent = paused ? 'Пауза' : 'Идёт передача';
    for (const id of ['guestLevel', 'myLevel']) $<HTMLMeterElement>(id).value = 0;
  }
};
startButton.onclick = async () => {
  startButton.disabled = true;
  $('err').textContent = '';
  try {
    const tab = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: { suppressLocalAudioPlayback: false },
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'exclude',
      systemAudio: 'exclude',
      monitorTypeSurfaces: 'exclude',
    } as DisplayMediaStreamOptions);
    streams.push(tab);
    const screen = tab.getVideoTracks()[0];
    if (screen?.getSettings().displaySurface !== 'browser')
      throw new Error('Выберите именно вкладку звонка.');
    screen.enabled = false;
    if (!tab.getAudioTracks().length)
      throw new Error(
        'Во вкладке не включена передача звука. Выберите её ещё раз и поставьте галочку звука.',
      );
    if (done) {
      releaseMedia();
      return;
    }
    const end = () => finish();
    screen.onended = end;
    audioTrack(tab).onended = end;
    let mic: MediaStream | undefined,
      micFailed = false;
    if (microphoneToggle.checked) {
      try {
        mic = await navigator.mediaDevices.getUserMedia({
          video: false,
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            deviceId: deviceSelect.value ? { exact: deviceSelect.value } : undefined,
          },
        });
        streams.push(mic);
        audioTrack(mic).onended = () => {
          mic = undefined;
          micFailed = true;
          $('yourRow').style.display = 'none';
          if (!done && active && socket.readyState === 1)
            socket.send(JSON.stringify({ op: 'micEnded' }));
        };
      } catch {
        mic = undefined;
        micFailed = true;
      }
    }
    if (done || socket.readyState !== 1) {
      releaseMedia();
      return;
    }
    audioContext = new AudioContext({ sampleRate: 48000 });
    await audioContext.audioWorklet.addModule('/input.js');
    await audioContext.resume();
    if (done) {
      releaseMedia();
      return;
    }
    connectInput(audioContext, tab, 1);
    if (mic) connectInput(audioContext, mic, 2);
    socket.send(
      JSON.stringify({
        op: 'attached',
        mic: !!mic,
        micFailed,
        device: mic ? audioTrack(mic).label : '',
      }),
    );
    active = true;
    $('badge').textContent = 'Идёт передача';
    $('badge').className = 'on';
    $('title').textContent = 'Звук подключён';
    $('info').textContent =
      'Вернитесь в Dot Persona. Оставьте эту вкладку открытой до конца разговора.';
    $('setup').hidden = true;
    $('meters').hidden = false;
    $('yourRow').style.display = mic ? 'grid' : 'none';
    $('finish').hidden = false;
  } catch (error) {
    releaseMedia();
    if (!done)
      $('err').textContent =
        error instanceof DOMException
          ? 'Выбор отменён или нет разрешения. Попробуйте ещё раз.'
          : String((error as Error).message);
    startButton.disabled = false;
  }
};
$('finish').onclick = () => finish();
window.addEventListener('pagehide', () => finish());
