/**
 * When this process gives the lock of a room back.
 *
 * Each join that runs can still open its room, so the lock stays until the last
 * join of the room ends and the room does not exist. Without the lock, a second
 * process could open its own room for the same note.
 */
export type RoomLocks = {
  /** Gives the lock back, unless the room or a join of it needs the lock. */
  readonly releaseUnused: (key: string) => void;
  /** Runs one join of a room and gives an unused lock back after it. */
  readonly whileJoining: (
    key: string,
    join: () => Promise<void>,
  ) => Promise<void>;
};

export function createRoomLocks(ports: {
  readonly hasRoom: (key: string) => boolean;
  readonly release: (key: string) => void;
}): RoomLocks {
  const joining = new Map<string, number>();
  const releaseUnused = (key: string): void => {
    if (!joining.has(key) && !ports.hasRoom(key)) ports.release(key);
  };
  return {
    releaseUnused,
    async whileJoining(key, join) {
      joining.set(key, (joining.get(key) ?? 0) + 1);
      try {
        await join();
      } finally {
        const left = (joining.get(key) ?? 1) - 1;
        if (left > 0) joining.set(key, left);
        else joining.delete(key);
        releaseUnused(key);
      }
    },
  };
}
