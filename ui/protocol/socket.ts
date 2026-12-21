import { readServerEvent, type ServerEvent } from './events';
import { localToken } from './http';

export type MeetingCommand =
  | { op: 'attachWindows' | 'end' }
  | { op: 'pause'; pause: boolean }
  | { op: 'probe'; text: string; seq: number; turn: number };

export class Wire {
  private socket?: WebSocket;
  connected = false;
  async start(onMessage: (event: ServerEvent | ArrayBuffer) => void, onClose: () => void) {
    const token = await localToken();
    const channel = new WebSocket(`ws://${location.host}/ws`);
    this.socket = channel;
    channel.binaryType = 'arraybuffer';
    channel.onopen = () => channel.send(JSON.stringify({ token }));
    channel.onmessage = (event) => {
      const message = readServerEvent(event.data);
      if (!message) return;
      this.connected = true;
      onMessage(message);
    };
    channel.onclose = () => {
      this.connected = false;
      onClose();
    };
  }
  send(command: MeetingCommand & { id: string }) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(command));
  }
  close() {
    this.socket?.close();
  }
}
