import assert from 'node:assert/strict';
import test from 'node:test';
import {
  escapeEmail,
  renderEmail,
  type EmailContent,
} from './email-template.ts';

const origin = 'https://notes.example.test';
const hostile = `A <script>alert("x")</script> & 'value'`;
const content = {
  heading: hostile,
  preview: hostile,
  paragraphs: [hostile],
  details: [[hostile, hostile]],
  guidance: hostile,
  action: {
    label: hostile,
    url: `${origin}/reset#${hostile}`,
  },
  note: hostile,
} as const satisfies EmailContent;

await test('every dynamic content field is escaped in HTML and stays readable in text', () => {
  const supportUrl = `https://support.example.test/?q=${hostile}`;
  const message = renderEmail({
    origin,
    subject: hostile,
    supportUrl,
    content,
  });
  assert.doesNotMatch(message.html, /<script>|alert\("x"\)/);
  assert.ok(message.html.includes(escapeEmail(hostile)));
  assert.ok(message.html.includes(`href="${escapeEmail(content.action.url)}"`));
  assert.ok(message.html.includes(`href="${escapeEmail(supportUrl)}"`));
  assert.ok(message.text.includes(hostile));
  assert.ok(message.text.includes(content.action.url));
  assert.ok(message.text.includes(supportUrl));
  assert.equal(escapeEmail(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;');
});

await test('links refuse active schemes, credentials and foreign action origins', () => {
  for (const url of [
    'javascript:alert(1)',
    'data:text/html,test',
    'https://user:password@notes.example.test/',
    'https://other.example.test/',
  ]) {
    assert.throws(() =>
      renderEmail({
        origin,
        subject: 'Test',
        content: { ...content, action: { label: 'Open', url } },
      }),
    );
  }
  assert.throws(() =>
    renderEmail({
      origin,
      subject: 'Test',
      content,
      supportUrl: 'javascript:alert(1)',
    }),
  );
});

await test('the text alternative presents each instruction in the same order', () => {
  const action = { label: 'Open account', url: origin + '/login' };
  const words = {
    heading: 'Test heading',
    preview: 'Preview',
    paragraphs: ['Account details follow.'],
    details: [['Status', 'Locked']],
    guidance: 'Signing in opens account settings.',
    action,
    note: 'Review this message.',
  } as const satisfies EmailContent;
  const message = renderEmail({ origin, subject: 'Test', content: words });
  assert.equal(
    message.text,
    [
      words.heading,
      words.paragraphs[0],
      'Status\nLocked',
      words.guidance,
      action.label + '\n' + action.url,
      words.note,
      'Sent by Tidy Notebook at notes.example.test.\n',
    ].join('\n\n'),
  );
  assert.ok(
    message.html.indexOf(words.note) <
      message.html.indexOf('If the button does not work'),
  );
});

await test('the layout includes color, date and fallback link safeguards', () => {
  const message = renderEmail({ origin, subject: 'Test', content });
  assert.match(message.html, /\[data-ogsc\]/);
  assert.match(message.html, /\[data-ogsb\]/);
  assert.match(message.html, /telephone=no,date=no,address=no,email=no/);
  assert.match(message.html, /class="link"[^>]*word-break:break-all/);
  assert.equal((message.html.match(/&#847;&zwnj;&nbsp;/g) ?? []).length, 32);
});

await test('Outlook gets padding inside the anchor, and both logos are optional', () => {
  const message = renderEmail({ origin, subject: 'Test', content });
  assert.match(message.html, /class="logo-dark"[^>]*display:none;mso-hide:all/);
  assert.equal((message.html.match(/alt=""/g) ?? []).length, 2);
  assert.equal((message.html.match(/class="button"/g) ?? []).length, 1);
  assert.match(
    message.html,
    /<a class="button"[^>]*>\s*<!--\[if mso\]><i hidden style="mso-font-width:100%;mso-text-raise:24pt"/,
  );
  assert.match(message.html, /text-transform:lowercase">Tidy Notebook/);
});
