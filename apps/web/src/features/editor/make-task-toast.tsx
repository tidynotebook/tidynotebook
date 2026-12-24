import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button, Toast, buttonClassName } from '@tidynotebook/ui';
import type { MadeNoteTasks } from '../tasks/make-note-tasks.ts';

const noticeMs = 8000;

export function MakeTaskToast({
  notice,
  change,
}: {
  notice: MadeNoteTasks;
  change: (next: MadeNoteTasks | null) => void;
}) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(() => change(null), noticeMs);
    return () => window.clearTimeout(timer);
  }, [notice, held, change]);
  const { undo, path, message } = notice;
  return (
    <Toast
      message={message}
      onDismiss={() => change(null)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      onPointerEnter={(event) => setHeld(event.pointerType !== 'touch')}
      onPointerLeave={() => setHeld(false)}
    >
      {path !== null && (
        <>
          {undo && (
            <Button
              variant="secondary"
              size="compact"
              onClick={() => {
                void undo().then(
                  () => change(null),
                  () =>
                    change({
                      ...notice,
                      message: 'The task is still there. Try again.',
                    }),
                );
              }}
            >
              Undo
            </Button>
          )}
          <Link
            to={path}
            className={buttonClassName({
              variant: 'secondary',
              size: 'compact',
            })}
          >
            Open
          </Link>
        </>
      )}
    </Toast>
  );
}
