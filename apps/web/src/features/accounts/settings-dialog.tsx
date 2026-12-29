/** Settings uses an action view; other pages keep their standalone dialog. */
import {
  lazy,
  Suspense,
  useContext,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { Dialog, DialogBody } from '@tidynotebook/ui';
import { usePhoneSettings } from './use-phone-settings.ts';
import { SettingsActionContext } from './settings-action-context.ts';
const SettingsAction = lazy(() => import('./settings-action.tsx'));

/** Loads the in-panel action only when Settings needs it. */
export function SettingsDialog({
  description,
  level = false,
  ...props
}: ComponentProps<typeof Dialog> & {
  readonly description?: string;
  readonly level?: boolean;
}): ReactNode {
  const context = useContext(SettingsActionContext);
  const phone = usePhoneSettings();
  if (context === null || (!phone && !level && !props.headerActions)) {
    if (!description) return <Dialog {...props} />;
    const descriptionId = `${props.titleId}-description`;
    return (
      <Dialog
        {...props}
        describedBy={[descriptionId, props.describedBy]
          .filter(Boolean)
          .join(' ')}
      >
        <DialogBody className="shrink-0">
          <p id={descriptionId} className="text-body text-muted">
            {description}
          </p>
        </DialogBody>
        {props.children}
      </Dialog>
    );
  }
  if (!props.open) return null;
  return (
    <Suspense fallback={null}>
      <SettingsAction {...props} description={description} context={context} />
    </Suspense>
  );
}
