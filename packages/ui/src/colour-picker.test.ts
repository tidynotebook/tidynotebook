/** One value in three controls: the area, the hue slider and the hex field. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, useState } from 'react';
import { ColourPicker } from './colour-picker.tsx';

const window = new Window();
Object.assign(globalThis, {
  window,
  document: window.document,
  DOMRect: window.DOMRect,
  Event: window.Event,
  HTMLElement: window.HTMLElement,
  HTMLInputElement: window.HTMLInputElement,
  matchMedia: () => ({ matches: false }),
  IS_REACT_ACT_ENVIRONMENT: true,
});
Object.assign(window, { matchMedia });
const { createRoot } = await import('react-dom/client');

const automaticColour = '#7446a8';

async function open(t: TestContext, start: string | null) {
  const place = document.createElement('div');
  document.body.append(place);
  const root = createRoot(place);
  let current = start;
  function Holder() {
    const [colour, setColour] = useState(start);
    current = colour;
    const value = colour ?? automaticColour;
    return createElement(ColourPicker, {
      id: 'colour',
      value,
      onChange: setColour,
      automatic: colour === null,
      onAutomatic: (automatic) => setColour(automatic ? null : value),
    });
  }
  await act(async () => root.render(createElement(Holder)));
  t.after(async () => {
    await act(async () => root.unmount());
    place.remove();
  });
  const one = <Found extends HTMLElement>(selector: string): Found => {
    const found = place.querySelector<Found>(selector);
    assert.ok(found, selector);
    return found;
  };
  const slider = (name: string) =>
    one<HTMLInputElement>(`input[aria-label="${name}"]`);
  const field = slider('Hex value');
  const type = (text: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(field),
        'value',
      )?.set?.call(field, text);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  const press = (name: string, key: string, shiftKey = false) =>
    act(async () => {
      slider(name).dispatchEvent(
        Object.assign(
          new Event('keydown', { bubbles: true, cancelable: true }),
          { key, shiftKey },
        ),
      );
    });
  const drag = (area: HTMLElement, ...points: [number, number][]) =>
    act(async () => {
      let held = false;
      Object.assign(area, {
        setPointerCapture: () => (held = true),
        hasPointerCapture: () => held,
        getBoundingClientRect: () => ({
          left: 100,
          top: 100,
          width: 200,
          height: 100,
        }),
      });
      for (const [index, [clientX, clientY]] of points.entries())
        area.dispatchEvent(
          Object.assign(
            new Event(index === 0 ? 'pointerdown' : 'pointermove', {
              bubbles: true,
            }),
            {
              clientX,
              clientY,
              pointerId: 1,
              pointerType: 'mouse',
              isPrimary: true,
              button: 0,
            },
          ),
        );
    });
  const automatic = one<HTMLInputElement>('input[type="checkbox"]');
  return {
    colour: () => current,
    field,
    slider,
    type,
    press,
    drag,
    shade: one('[role="group"][data-own-drag]'),
    automatic,
    toggle: () => act(async () => automatic.click()),
    leave: () =>
      act(async () => {
        field.dispatchEvent(new Event('focusout', { bubbles: true }));
      }),
    refuse: () =>
      act(async () => {
        field.dispatchEvent(new Event('invalid', { cancelable: true }));
      }),
    error: () => place.querySelector('[role="alert"]')?.textContent ?? '',
  };
}

await test('a drag changes the colour, also from outside the area', async (t) => {
  const picker = await open(t, '#ff0000');
  await picker.drag(picker.shade, [200, 100], [900, -50]);
  assert.equal(picker.colour(), '#ff0000');
  await picker.drag(picker.shade, [200, 150]);
  assert.equal(picker.colour(), '#804040');
  assert.equal(picker.field.value, '#804040');
  await picker.drag(picker.shade, [200, 150], [0, 900]);
  assert.equal(picker.colour(), '#000000');
});

await test('the bar takes a press past each end of the hue', async (t) => {
  const picker = await open(t, '#00ff00');
  const bar = picker.slider('Hue').parentElement;
  const track = bar?.querySelector<HTMLElement>(':scope > div');
  assert.ok(bar && track);
  assert.ok(bar.matches('[data-own-drag]'));
  track.getBoundingClientRect = () => new DOMRect(108, 100, 184, 20);
  await picker.drag(bar, [102, 110]);
  assert.equal(picker.colour(), '#ff0000');
  assert.equal(picker.slider('Hue').value, '0');
  await picker.drag(bar, [298, 110]);
  assert.equal(picker.slider('Hue').value, '360');
  await picker.drag(bar, [200, 110]);
  assert.equal(picker.slider('Hue').value, '180');
});

await test('the hue survives a drag through white, grey and black', async (t) => {
  const picker = await open(t, '#0000ff');
  for (const point of [
    [100, 100],
    [100, 150],
    [250, 200],
  ] satisfies [number, number][]) {
    await picker.drag(picker.shade, point);
    assert.equal(picker.slider('Hue').value, '240');
  }
  await picker.drag(picker.shade, [300, 100]);
  assert.equal(picker.colour(), '#0000ff');
});

await test('arrow keys move by 1, and by 10 with Shift', async (t) => {
  const picker = await open(t, '#ff0000');
  await picker.press('Saturation', 'ArrowLeft', true);
  assert.equal(picker.slider('Saturation').value, '90');
  await picker.press('Saturation', 'ArrowDown');
  assert.equal(picker.slider('Brightness').value, '99');
  assert.equal(document.activeElement, picker.slider('Brightness'));
  await picker.press('Hue', 'ArrowRight', true);
  await picker.press('Hue', 'ArrowRight');
  assert.equal(picker.slider('Hue').value, '11');
  assert.equal(
    picker.slider('Hue').getAttribute('aria-valuetext'),
    '11 degrees, red',
  );
  await picker.press('Hue', 'End');
  assert.equal(picker.slider('Hue').value, '360');
});

await test('an incomplete hex value keeps the last colour, and Save refuses it', async (t) => {
  const picker = await open(t, '#0000ff');
  await picker.type('#12');
  assert.equal(picker.colour(), '#0000ff');
  assert.equal(picker.error(), '');
  await picker.refuse();
  assert.match(picker.error(), /3 or 6 digits/);
  await picker.type('#12a');
  assert.equal(picker.error(), '');
  assert.equal(picker.colour(), '#1122aa');
  await picker.type(' 7447A3 ');
  assert.equal(picker.colour(), '#7447a3');
  await picker.leave();
  assert.equal(picker.field.value, '#7447a3');
});

await test('Automatic keeps the colour on the screen when it goes off', async (t) => {
  const picker = await open(t, null);
  assert.equal(picker.automatic.checked, true);
  await picker.toggle();
  assert.equal(picker.colour(), automaticColour);
  await picker.type('#ff0000');
  await picker.toggle();
  assert.equal(picker.colour(), null);
  assert.equal(picker.field.value, automaticColour);
});
