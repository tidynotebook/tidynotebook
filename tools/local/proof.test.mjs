import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  changeTypes,
  help,
  main,
  maximumBytes,
  plainText,
  pullRequestPath,
  readProof,
  renderPage,
} from './proof.mjs';
import { record } from '../workspace.mjs';

/** @type {Record<string, string>} */
const files = {
  'a.png': 'png one',
  'b.png': 'png two',
  'flow.webm': 'webm',
  'fail.txt': 'not ok 1 - keeps the name\n',
  'pass.txt': 'ok 1 - keeps the name\n',
  'slow.txt': 'p95 412.5 ms\n',
  'fast.txt': 'p95 130 ms\n',
  'empty.txt': '',
  'summary.md': 'All tests passed.',
};
/** @param {string} name */
const read = (name) => {
  const content = files[name];
  if (content === undefined) throw new Error('ENOENT');
  return Buffer.from(content);
};

/** @param {string} shows @param {string} file @param {object} [more] */
const media = (shows, file, more) => ({ shows, file, ...more });
/** @param {string} shows @param {string} file @param {object} [more] */
const output = (shows, file, more) => ({
  shows,
  file,
  command: 'node run',
  ...more,
});
const stored = output('stored', 'pass.txt');

/** Evidence that is sufficient for each type of changed behavior. */
const complete = {
  look: [
    media('before', 'a.png', { view: 'phone' }),
    media('after', 'b.png', { view: 'phone' }),
    media('before', 'a.png', { view: 'desktop' }),
    media('after', 'b.png', { view: 'desktop' }),
  ],
  flow: [
    media('start', 'a.png'),
    media('action', 'b.png'),
    media('result', 'b.png'),
  ],
  fix: [output('base', 'fail.txt'), output('branch', 'pass.txt')],
  api: [output('result', 'pass.txt')],
  sync: [media('flow', 'flow.webm')],
  performance: [
    output('before', 'slow.txt', { value: '412.5 ms' }),
    output('after', 'fast.txt', { value: '130 ms' }),
  ],
  migration: [
    output('before', 'fail.txt', { view: 'schema' }),
    output('after', 'pass.txt', { view: 'schema' }),
    output('before', 'fail.txt', { view: 'rows' }),
    output('after', 'pass.txt', { view: 'rows' }),
  ],
};

/**
 * @param {string} type
 * @param {readonly unknown[]} evidence
 * @param {object} [more]
 */
const manifest = (type, evidence, more) => ({
  type,
  claims: [{ claim: 'It works.', stores: false, evidence, ...more }],
  notVerified: [],
});
/** @param {unknown} input */
const problems = (input) => readProof(input, read).problems.join('\n');

await test('complete evidence of each type passes', () => {
  for (const [type, evidence] of Object.entries(complete))
    assert.equal(problems(manifest(type, evidence)), '', type);
  assert.equal(
    problems({ type: 'none', statement: 'A rename only.', notVerified: [] }),
    '',
  );
  assert.deepEqual(
    [...Object.keys(complete), 'none'],
    Object.keys(changeTypes),
  );
});

await test('each type refuses a claim with one evidence file less', () => {
  for (const [type, evidence] of Object.entries(complete))
    for (const index of evidence.keys()) {
      const rest = evidence.toSpliced(index, 1);
      assert.match(
        problems(manifest(type, rest)),
        /add evidence that shows|Add "evidence" with files/,
        `${type} without entry ${index}`,
      );
    }
});

await test('a sentence alone is not evidence', () => {
  assert.match(problems(manifest('api', [])), /Add "evidence" with files/);
  assert.match(
    problems(manifest('api', ['I ran it and it works.'])),
    /a sentence is not evidence/,
  );
  assert.match(
    problems(manifest('api', [{ shows: 'result', text: 'ok' }])),
    /"text" is not known.*\n.*add "file"/,
  );
});

await test('evidence is a captured file or raw output with its command', () => {
  assert.match(
    problems(manifest('api', [{ shows: 'result', file: 'pass.txt' }])),
    /add "command"/,
  );
  assert.match(
    problems(manifest('api', [output('result', 'summary.md')])),
    /written summary/,
  );
  assert.match(
    problems(manifest('api', [output('result', 'empty.txt')])),
    /is empty/,
  );
  assert.match(
    problems(manifest('api', [output('result', 'missing.txt')])),
    /cannot be read/,
  );
  assert.match(
    problems(manifest('api', [media('result', 'a.png')])),
    /raw output/,
  );
});

await test('a change that stores data needs a second view', () => {
  const { flow, fix, api, sync } = complete;
  for (const [type, items] of Object.entries({ flow, fix, api, sync })) {
    assert.match(
      problems(manifest(type, items, { stores: true })),
      /shows "stored"/,
    );
    assert.equal(
      problems(manifest(type, [...items, stored], { stores: true })),
      '',
    );
    assert.match(
      problems(manifest(type, items, { stores: undefined })),
      /add "stores"/,
    );
  }
});

await test('a bug fix shows the failure and the correct result of one command', () => {
  assert.match(
    problems(
      manifest('fix', [
        output('base', 'pass.txt'),
        output('branch', 'pass.txt'),
      ]),
    ),
    /the failure is not shown/,
  );
  assert.match(
    problems(
      manifest('fix', [
        output('base', 'fail.txt'),
        output('branch', 'pass.txt', { command: 'other' }),
      ]),
    ),
    /same "command"/,
  );
});

await test('a performance number comes from the raw output', () => {
  const [before, after] = complete.performance;
  assert.match(
    problems(manifest('performance', [before, { ...after, value: '90 ms' }])),
    /the number 90 is not in the raw output of the "after" run/,
  );
  assert.match(
    problems(manifest('performance', [before, { ...after, value: 'faster' }])),
    /add "value"/,
  );
});

await test('only "before" can be absent, with a reason', () => {
  const [, after] = complete.look;
  const absent = { shows: 'before', view: 'phone', absent: 'A new screen.' };
  assert.equal(
    problems(manifest('look', [absent, after, ...complete.look.slice(2)])),
    '',
  );
  assert.match(
    problems(manifest('fix', [{ shows: 'base', absent: 'No time.' }])),
    /only for "shows": "before"/,
  );
});

await test('the manifest states what is not verified and has its main type', () => {
  const { notVerified, ...rest } = manifest('api', complete.api);
  assert.deepEqual(notVerified, []);
  assert.match(problems(rest), /Add "notVerified"/);
  assert.match(problems({ ...rest, notVerified: [''] }), /Add "notVerified"/);
  assert.match(
    problems(manifest('flow', complete.api, { type: 'api' })),
    /Add a claim of the main type "flow"/,
  );
  assert.match(problems({ type: 'none', notVerified: [] }), /Add "statement"/);
  assert.match(problems({ claims: [], notVerified: [] }), /Add "type"/);
});

await test('raw output loses its terminal sequences and keeps its lines', () => {
  assert.equal(
    plainText('\u001b[32mok\u001b[0m\r\n\ta\u0000b\n'),
    'ok\n\tab\n',
  );
});

const pull = {
  url: 'https://github.com/o/r/pull/7',
  title: 'fix: a <b> name',
  commit: 'abcdef0123456789abcdef0123456789abcdef01',
  date: '2026-12-19 10:00 UTC',
};

await test('the page escapes its text and asks no other host', () => {
  files['markup.txt'] = '<script src="https://example.com/x.js"></script>';
  const { proof } = readProof(
    {
      type: 'api',
      claims: [
        {
          claim: 'It <i>works</i>.',
          stores: false,
          evidence: [
            output('result', 'markup.txt'),
            media('after', 'a.png'),
            media('flow', 'flow.webm'),
          ],
        },
      ],
      notVerified: ['Safari & iOS'],
    },
    read,
  );
  const page = renderPage(proof, pull);
  assert.match(page, /fix: a &lt;b&gt; name/);
  assert.match(page, /It &lt;i&gt;works&lt;\/i&gt;\./);
  assert.match(page, /<li>Safari &amp; iOS<\/li>/);
  assert.match(page, /abcdef012345/);
  assert.match(page, /<img src="data:image\/png;base64,/);
  assert.match(page, /<video src="data:video\/webm;base64,/);
  assert.doesNotMatch(page, /<script|<link|(?:src|srcset)="http|@import|url\(/);
  assert.match(page, /default-src 'none'/);
});

await test('the page always has the section Not verified', () => {
  const { proof } = readProof(
    { type: 'none', statement: 'A rename only.', notVerified: [] },
    read,
  );
  const page = renderPage(proof, pull);
  assert.match(page, /<h2>Not verified<\/h2><p>Nothing is left to verify/);
  assert.match(page, /A rename only\./);
});

await test('the address must name a pull request', () => {
  assert.equal(
    pullRequestPath('https://github.com/o/r/pull/7/files'),
    'repos/o/r/pulls/7',
  );
  for (const url of ['7', 'https://github.com/o/r', 'https://x.com/o/r/pull/7'])
    assert.throws(() => pullRequestPath(url), /is not a pull request/);
});

await test('the command publishes on the head commit, or writes a file', () => {
  const directory = mkdtempSync(join(tmpdir(), 'proof-test-'));
  try {
    const manifestFile = join(directory, 'proof.json');
    writeFileSync(join(directory, 'pass.txt'), 'ok\n');
    writeFileSync(manifestFile, JSON.stringify(manifest('api', complete.api)));
    /** @type {{ args: readonly string[]; input: string | undefined }[]} */
    const calls = [];
    let printed = '';
    const options = {
      /** @param {readonly string[]} args @param {string} [input] */
      gh: (args, input) => {
        calls.push({ args, input });
        return input === undefined
          ? JSON.stringify({ title: pull.title, head: { sha: pull.commit } })
          : '{"number":3}';
      },
      /** @param {string} line */
      print: (line) => {
        printed += line;
      },
      now: () => new Date('2026-12-19T10:00:00Z'),
    };
    assert.equal(main([pull.url, manifestFile], options), 0);
    assert.equal(
      printed,
      `https://github.com/o/r/pull/7/artifacts/3 on ${pull.commit}\n`,
    );
    assert.deepEqual(calls[1]?.args.slice(0, 4), [
      'api',
      '-X',
      'PUT',
      'repos/o/r/pulls/7/artifacts/proof',
    ]);
    const body = record(JSON.parse(calls[1]?.input ?? ''));
    assert.equal(body.type, 'embedded_html');
    assert.equal(body.commit_oid, pull.commit);

    const out = join(directory, 'page.html');
    main([pull.url, manifestFile, '--out', out], options);
    assert.equal(calls.length, 3);
    assert.equal(readFileSync(out, 'utf8'), body.body);

    writeFileSync(join(directory, 'pass.txt'), 'x'.repeat(maximumBytes));
    assert.throws(
      () => main([pull.url, manifestFile], options),
      /the limit is 16\.8 MB.*pass\.txt \(16\.8 MB\)/,
    );
    writeFileSync(manifestFile, '{}');
    assert.throws(
      () => main([pull.url, manifestFile], options),
      /The proof is not complete:/,
    );
    assert.throws(() => main([], options), /Usage:/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

await test('the help names each type', () => {
  for (const type of Object.keys(changeTypes))
    assert.match(help, new RegExp(`^  ${type} +\\S`, 'm'));
});
