import {
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  Notice,
} from '@tidynotebook/ui';
import { UnsavedTextContext } from '../../app/unsaved-text-context.ts';
import { SignedInFooter } from './signed-in-footer.tsx';

/** How long a last write can run before the page speaks about it. */
const lastWriteMs = 1000;

/** Whether the application behind this page holds text that no write took. */
function useUnsavedText(): boolean {
  const { held } = useContext(UnsavedTextContext);
  return useSyncExternalStore(held.subscribe, held.get);
}

/** Says that a hidden note has text that this device could not save. */
export function UnsavedTextNotice(): ReactNode {
  const unsaved = useUnsavedText();
  const [told, setTold] = useState(false);
  useEffect(() => {
    if (!unsaved) return;
    const timer = window.setTimeout(() => {
      setTold(true);
    }, lastWriteMs);
    return () => {
      window.clearTimeout(timer);
      setTold(false);
    };
  }, [unsaved]);
  return told ? (
    <Notice
      tone="problem"
      message="This device could not save the last text of a note. Keep this tab open and accept the terms to save it."
    />
  ) : null;
}

/** The account and Sign out, which asks first when it loses text. */
export function ConsentFooter({
  email,
  disabled,
  onSignOut,
}: {
  readonly email: string | null | undefined;
  readonly disabled: boolean;
  readonly onSignOut: () => void;
}): ReactNode {
  const unsaved = useUnsavedText();
  const [asks, setAsks] = useState(false);
  const close = (): void => {
    setAsks(false);
  };
  return (
    <>
      <SignedInFooter
        email={email}
        disabled={disabled}
        onSignOut={() => {
          if (unsaved) setAsks(true);
          else onSignOut();
        }}
      />
      {asks ? (
        <Dialog
          open
          onClose={close}
          title="Sign out?"
          titleId="lose-text-title"
          width="small"
          align="center"
        >
          <DialogBody>
            <p className="m-0 text-body text-strong">
              This device could not save the last text of a note. If you sign
              out, you lose that text.
            </p>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                close();
                onSignOut();
              }}
            >
              Sign out
            </Button>
          </DialogFooter>
        </Dialog>
      ) : null}
    </>
  );
}
