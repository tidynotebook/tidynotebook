import {
  useContext,
  useState,
  type ComponentPropsWithRef,
  type ReactNode,
} from 'react';
import { Stack } from './primitives.tsx';
import { type SpaceValue } from './space-classes.ts';
import { FormSubmittedContext } from './form-context.ts';
import { useValidationFocus } from './validation-focus.ts';
import { useSettingsSurface } from './settings-surface.ts';
import {
  DialogInsetContext,
  SectionFormContext,
} from './dialog-layout-context.ts';
/** A form either groups fields or contains independently padded regions. */
export function Form({
  noValidate: customValidation = false,
  onSubmit,
  regions = false,
  section = false,
  column,
  fill,
  className = '',
  gap = regions ? 0 : 3,
  children,
  ...props
}: ComponentPropsWithRef<'form'> & {
  readonly regions?: boolean;
  readonly section?: boolean;
  readonly column?: boolean;
  /** Fill a fixed frame, including a section form with a scrolling body. */
  readonly fill?: boolean;
  readonly gap?: SpaceValue;
}): ReactNode {
  const [submitted, setSubmitted] = useState(false);
  const focusInvalid = useValidationFocus();
  const dialogInset = useContext(DialogInsetContext);
  const settings = useSettingsSurface();
  // The body of the dialog scrolls and clips. A clip here would cut the focus
  // rings that the body has room for.
  const openEdge = regions && dialogInset && fill === undefined;
  const bounded = column ?? (settings || dialogInset);
  return (
    <SectionFormContext.Provider value={section}>
      <FormSubmittedContext.Provider value={submitted}>
        <Stack
          {...props}
          className={`${openEdge ? 'min-h-0 flex-1' : ''} ${bounded && !section ? 'w-full fine:max-w-lg fine:self-start' : ''} ${section && fill !== true ? 'fine:flex-none' : ''} ${className}`}
          as="form"
          noValidate
          onReset={(event) => {
            // The fields are controlled, so only the errors go away.
            event.preventDefault();
            setSubmitted(false);
          }}
          onSubmit={(event) => {
            const form = event.currentTarget;
            setSubmitted(true);
            if (!customValidation && !form.checkValidity()) {
              event.preventDefault();
              focusInvalid(form);
              return;
            }
            onSubmit?.(event);
            if (regions && event.defaultPrevented) focusInvalid(form);
          }}
          gap={regions && dialogInset ? 'edge' : gap}
          fill={fill ?? (regions && !openEdge)}
        >
          {children}
        </Stack>
      </FormSubmittedContext.Provider>
    </SectionFormContext.Provider>
  );
}
