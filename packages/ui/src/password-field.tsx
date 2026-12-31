import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { Button, TextField, type InputProps } from './controls.tsx';
import { labelInSentence } from './control-classes.ts';
import { holdScroll } from './hold-scroll.ts';
import { inputSettings } from './input-focus.ts';
import { EyeIcon, EyeOffIcon } from './page-icons.tsx';

/** A password input with an eye at its end. */
function PasswordInput({ label, className, ...props }: InputProps): ReactNode {
  const [shown, setShown] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const show = (next: boolean): void => {
    const restore = box.current ? holdScroll(box.current) : undefined;
    flushSync(() => setShown(next));
    restore?.();
  };
  // A password manager offers to save a password field only, and a shown
  // password does not stay on the screen after a failure.
  useEffect(() => {
    if (!shown) return;
    const form = box.current?.closest('form');
    const hide = () => show(false);
    form?.addEventListener('submit', hide);
    return () => form?.removeEventListener('submit', hide);
  }, [shown]);
  // "Show the password again" would sound like one more time.
  const name = labelInSentence(label).replace(/^(.*) again$/, 'second $1');
  const action = `${shown ? 'Hide' : 'Show'} the ${name}`;
  return (
    <div ref={box} className="relative">
      <input
        {...props}
        className={`${className ?? ''} pe-10 coarse:pe-12`}
        {...inputSettings(shown ? 'shown-password' : 'password')}
      />
      <Button
        variant="ghost"
        icon={shown ? <EyeOffIcon /> : <EyeIcon />}
        iconSize="toolbar"
        label={action}
        tooltip={action}
        className="absolute end-1.5 top-1/2 -translate-y-1/2 coarse:end-0"
        onMouseDown={(event) => {
          // The input keeps the focus, so the keyboard of a phone stays open.
          event.preventDefault();
        }}
        onClick={() => show(!shown)}
      />
    </div>
  );
}

/**
 * A labeled password input. The eye at its end shows and hides the value. It
 * is there from the start, also in an empty field, so nothing moves.
 */
export function PasswordField(
  props: Omit<ComponentProps<typeof TextField>, 'inputType' | 'Input'>,
): ReactNode {
  return <TextField {...props} Input={PasswordInput} />;
}
