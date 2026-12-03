import { searchLocal } from '@notesapp/sync';
import type { DeviceSearchRequest } from './device-search.ts';

export default function findDeviceMatches({
  query,
  files,
}: DeviceSearchRequest) {
  return searchLocal(query, files);
}

self.onmessage = (event: MessageEvent<DeviceSearchRequest>): void => {
  self.postMessage(findDeviceMatches(event.data));
};
