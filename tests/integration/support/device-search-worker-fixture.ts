import type {
  DeviceSearchMessage,
  DeviceSearchOutput,
} from '../../../apps/web/src/shell/device-search-protocol.ts';

/** A search worker that records what the page posts to it. */
export const workers: FakeWorker[] = [];

class FakeWorker {
  readonly messages: DeviceSearchMessage[] = [];
  terminated = false;
  onmessage: ((event: { data: DeviceSearchOutput }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;

  constructor() {
    workers.push(this);
  }

  postMessage(message: DeviceSearchMessage): void {
    this.messages.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }
}

export default FakeWorker;
