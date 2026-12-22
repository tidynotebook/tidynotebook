import { useEffect, useState } from 'react';
import { useTabNoticeStream } from '../app/sync.ts';

type Presence = ReadonlyMap<string, readonly number[]>;

/** The notes that another person has open, with the colors of the people. */
export function useWorkspacePresence(workspaceId: string): Presence {
  const stream = useTabNoticeStream();
  const [presence, setPresence] = useState<Presence>(new Map());
  useEffect(() => {
    setPresence(new Map());
    return stream?.onLive((message) => {
      if (message === null) setPresence(new Map());
      else if (
        message.kind === 'workspacePresence' &&
        message.workspaceId === workspaceId
      )
        setPresence(
          new Map(
            message.notes.map((note) => [note.fileId, note.colorSlots ?? [0]]),
          ),
        );
    });
  }, [stream, workspaceId]);
  return presence;
}
