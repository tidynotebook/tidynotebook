import assert from 'node:assert/strict';
import test from 'node:test';
import { RequestContractError } from '../plugins/problem.ts';
import { dailyDate, sectionEnd } from './append.ts';

await test('the date of a daily note is today in the zone of the request', () => {
  const instant = new Date('2030-01-30T20:30:00.000Z');
  assert.deepEqual(dailyDate(null, instant, 'UTC'), {
    year: 2030,
    month: 1,
    day: 30,
  });
  const next = { year: 2030, month: 1, day: 31 };
  assert.deepEqual(dailyDate(null, instant, 'Asia/Kolkata'), next);
  assert.deepEqual(dailyDate('2030-01-31', instant, 'UTC'), next);
  for (const [date, zone] of [
    ['2030-02-30', 'UTC'],
    [null, 'Mars/One'],
    ['2030-01-31', 'Mars/One'],
  ] as const)
    assert.throws(() => dailyDate(date, instant, zone), RequestContractError);
});

await test('a request names one section, or the end of the note', () => {
  const source = '# A\nx\n## Log\ny\n# B\n## Log\n';
  const end = (body: object) => sectionEnd(body).sectionEnd?.(source);
  assert.equal(end({}), undefined);
  assert.equal(end({ heading: '# A' }), source.indexOf('# B'));
  assert.equal(end({ heading: '## Log' }), null);
  assert.equal(end({ heading: '# None' }), null);
  assert.equal(
    end({ heading: '## Log', headingOccurrence: 1 }),
    source.indexOf('# B'),
  );
  assert.equal(end({ heading: '## Log', headingOccurrence: 2 }), source.length);
  assert.equal(end({ heading: '## Log', headingOccurrence: 3 }), null);
  assert.throws(
    () => sectionEnd({ headingOccurrence: 1 }),
    RequestContractError,
  );
});
