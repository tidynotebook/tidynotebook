import assert from 'node:assert/strict';
import test from 'node:test';
import {
  forgetLostSetting,
  loseSetting,
  lostSettings,
  onLostSettings,
} from './lost-setting.ts';

await test('each lost text shows to its person until a new save or a dismissal', () => {
  let told = 0;
  const stop = onLostSettings(() => {
    told += 1;
  });
  loseSetting('ada', 'Name', 'Grace');
  loseSetting('ada', 'Name format', 'YYYY');
  assert.equal(lostSettings('ada'), 'Name "Grace", Name format "YYYY"');
  assert.equal(lostSettings('maya'), '');
  forgetLostSetting('Name');
  assert.equal(lostSettings('ada'), 'Name format "YYYY"');
  loseSetting('maya', 'Name', 'M');
  assert.equal(lostSettings('ada'), '');
  assert.equal(lostSettings('maya'), 'Name "M"');
  forgetLostSetting();
  assert.equal(lostSettings('maya'), '');
  assert.equal(told, 5);
  stop();
});
