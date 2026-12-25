import assert from 'node:assert/strict';
import test from 'node:test';
import { inputSettings, typeInFocusedField } from './input-focus.ts';

await test('an exact input shows its text, and the device leaves it alone', () => {
  assert.deepEqual(inputSettings('exact'), {
    type: 'text',
    autoComplete: 'off',
    autoCapitalize: 'none',
    autoCorrect: 'off',
    spellCheck: false,
  });
});

await test('every other input keeps its type and the settings of the browser', () => {
  assert.deepEqual(inputSettings('password'), { type: 'password' });
  assert.deepEqual(inputSettings(undefined), { type: 'text' });
});

/** An input with the parts that the typed text uses. */
class Input extends EventTarget {
  maxLength = -1;
  value: string;
  readonly selectionStart: number | null;
  readonly selectionEnd: number | null;
  constructor(value: string, start: number | null, end: number | null) {
    super();
    this.value = value;
    this.selectionStart = start;
    this.selectionEnd = end;
  }
  setRangeText(text: string, start: number, end: number): void {
    this.value = this.value.slice(0, start) + text + this.value.slice(end);
  }
}

await test('typed text replaces the selection, and the field says that it changed', () => {
  const names = ['document', 'HTMLInputElement', 'InputEvent'] as const;
  const before = names.map((name) =>
    Object.getOwnPropertyDescriptor(globalThis, name),
  );
  const type = (field: Input, text: string): number => {
    let changes = 0;
    field.addEventListener('input', () => {
      changes += 1;
    });
    const values = [{ activeElement: field }, Input, Event];
    for (const [index, name] of names.entries())
      Object.defineProperty(globalThis, name, {
        configurable: true,
        value: values[index],
      });
    typeInFocusedField(text);
    return changes;
  };
  try {
    const name = new Input('Old name', 0, 8);
    assert.equal(type(name, 'New'), 1);
    assert.equal(name.value, 'New');
    const short = new Input('', 0, 0);
    short.maxLength = 3;
    type(short, 'garden');
    assert.equal(short.value, 'gar');
    const checkbox = new Input('on', null, null);
    assert.equal(type(checkbox, 'garden'), 0);
    assert.equal(checkbox.value, 'on');
    assert.equal(type(new Input('', 0, 0), ''), 0);
  } finally {
    for (const [index, name] of names.entries()) {
      const old = before[index];
      if (old === undefined) Reflect.deleteProperty(globalThis, name);
      else Object.defineProperty(globalThis, name, old);
    }
  }
});
