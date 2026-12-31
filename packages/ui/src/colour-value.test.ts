import assert from 'node:assert/strict';
import test from 'node:test';
import {
  colourToHsv,
  hsvToColour,
  hueName,
  readColour,
} from './colour-value.ts';

await test('a pasted colour has 3 or 6 digits, with or without a hash', () => {
  for (const text of ['#7447a3', '7447A3', '  #7447A3\n'])
    assert.equal(readColour(text), '#7447a3');
  assert.equal(readColour('#F0c'), '#ff00cc');
  assert.equal(readColour('f0c'), '#ff00cc');
  for (const wrong of ['', '#', '#12', '#1234', '#12345', '#1234567', 'violet'])
    assert.equal(readColour(wrong), null, wrong);
});

await test('a colour comes back unchanged from its numbers', () => {
  for (let value = 0; value <= 0xffffff; value += 4099) {
    const colour = `#${value.toString(16).padStart(6, '0')}`;
    assert.equal(hsvToColour(colourToHsv(colour)), colour);
  }
});

await test('a grey and black keep the numbers that they do not have', () => {
  const violet = { hue: 270, saturation: 60, brightness: 80 };
  assert.equal(colourToHsv('#808080', violet).hue, 270);
  assert.deepEqual(colourToHsv('#000000', violet), {
    hue: 270,
    saturation: 60,
    brightness: 0,
  });
  assert.equal(colourToHsv('#808080').hue, 0);
});

await test('each end of the hue slider is red', () => {
  const full = { saturation: 100, brightness: 100 };
  assert.equal(hsvToColour({ hue: 0, ...full }), '#ff0000');
  assert.equal(hsvToColour({ hue: 360, ...full }), '#ff0000');
  assert.deepEqual([0, 210, 350, 360].map(hueName), [
    'red',
    'sky blue',
    'red',
    'red',
  ]);
});
