import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Button, Toast } from '@tidynotebook/ui';
import { useSession } from '../../app/session.ts';
import { useLocalStore } from '../../app/store.ts';
import { useRequestSync } from '../../app/sync.ts';
import { restoreNote } from './restore-note.ts';
import { type DeleteNotice } from './delete-notice-context.ts';

const undoNoticeMs = 8000;

/**
 * The notice that one note went to the trash, with one chance to restore it.
 *
 * It is the one `Toast` of the package: a raised surface at the foot of the
 * window that owns the live region, the measure and the arrival, so this
 * screen writes no width and no plane of its own. The button is an ordinary
 * button in the document order, so the offer is there for a reader and for
 * the keyboard. It stays on screen while someone uses it.
 */
export function DeleteToast({
  notice,
  dismiss,
}: {
  readonly notice: DeleteNotice;
  readonly dismiss: () => void;
}): ReactNode {
  const { store } = useLocalStore();
  const accountId = useSession().account?.accountId ?? null;
  const navigate = useNavigate();
  const requestSync = useRequestSync();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const toast = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const attempt = useRef({ restoring: false, restored: new Set<string>() });

  useEffect(() => {
    setBusy(false);
    setFailure(null);
    return () => {
      attempt.current = { restoring: false, restored: new Set<string>() };
    };
  }, [notice]);

  useEffect(() => {
    if (focused || hovered || busy || failure !== null) return;
    const timer = window.setTimeout(dismiss, undoNoticeMs);
    return () => window.clearTimeout(timer);
  }, [notice, dismiss, focused, hovered, busy, failure]);

  const close = (): void => {
    const shouldReturn = toast.current?.contains(document.activeElement);
    dismiss();
    if (!shouldReturn) return;
    window.requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return;
      previousFocus.current?.focus({ preventScroll: true });
      if (document.activeElement !== document.body) return;
      const target =
        Array.from(
          document.querySelectorAll<HTMLElement>('[aria-modal="true"]'),
        ).findLast((dialog) => !dialog.closest('[inert]')) ??
        document.querySelector('main');
      if (!target) return;
      if (!target.hasAttribute('tabindex')) {
        target.tabIndex = -1;
        target.addEventListener(
          'blur',
          () => target.removeAttribute('tabindex'),
          { once: true },
        );
      }
      target.focus({ preventScroll: true });
    });
  };

  const count = notice.items.length;
  const only = count === 1 ? notice.items[0] : undefined;
  const message =
    only === undefined
      ? `${String(count)} notes moved to Trash.`
      : `${only.name} moved to Trash.`;
  const restoreLabel =
    only === undefined
      ? `Restore ${String(count)} deleted notes`
      : `Restore ${only.name}`;
  const restore = (): void => {
    const current = attempt.current;
    if (current.restoring) return;
    current.restoring = true;
    setBusy(true);
    setFailure(null);
    const fail = (message: string): void => {
      if (current.restored.size > 0) requestSync();
      if (attempt.current !== current) return;
      current.restoring = false;
      setBusy(false);
      setFailure(
        current.restored.size > 0
          ? `${String(current.restored.size)} of ${String(count)} notes are back. Try Restore again for the other notes.`
          : message,
      );
    };
    void (async (): Promise<void> => {
      for (const item of notice.items) {
        if (current.restored.has(item.fileId)) continue;
        const outcome = await restoreNote(
          { store, accountId, workspaceId: notice.workspaceId },
          item.fileId,
        );
        if (!outcome.ok) {
          fail(outcome.message);
          return;
        }
        current.restored.add(item.fileId);
      }
      requestSync();
      if (attempt.current !== current) return;
      close();
      if (only === undefined) {
        void navigate(`/w/${notice.workspaceId}`);
        return;
      }
      void navigate(`/w/${notice.workspaceId}/notes/${only.fileId}`);
    })().catch(() => fail('The restore failed. Try Restore again.'));
  };

  return (
    // One message for one cause: a restore that did not work replaces the
    // sentence of the deletion, so the toast never stacks a general message
    // and a detailed one, and Restore stays on offer.
    <Toast
      ref={toast}
      message={failure ?? message}
      onDismiss={dismiss}
      onFocus={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        previousFocus.current =
          event.relatedTarget instanceof HTMLElement
            ? event.relatedTarget
            : null;
        setFocused(true);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setFocused(false);
      }}
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
    >
      <Button
        variant="secondary"
        size="compact"
        aria-disabled={busy}
        label={busy ? undefined : restoreLabel}
        onClick={restore}
      >
        {busy ? 'Restoring' : 'Restore'}
      </Button>
    </Toast>
  );
}
