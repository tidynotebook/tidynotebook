import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  configureClient,
  createFile,
  listFiles,
  updatePreferences,
} from '@notesapp/api-client';
import { isRecord } from '../browser.ts';
import { firstSave } from '../../integration/support/documents.ts';
import { data, signIn } from './fixture.ts';

const origin = process.env.UI_AUDIT_ORIGIN ?? 'http://localhost:3000';
const fixturePath =
  process.env.UI_AUDIT_FIXTURE ?? '.local-app/ui-audit-fixture.json';
const fixture: unknown = JSON.parse(await readFile(fixturePath, 'utf8'));
assert.ok(isRecord(fixture) && typeof fixture.workspaceId === 'string');
configureClient(origin, undefined);
const headers = await signIn(origin);
data(
  await updatePreferences({
    headers,
    body: { tasks: { timeZone: 'UTC', timeZoneAutomatic: false } },
  }),
);
const path = { workspaceId: fixture.workspaceId };
const held = data(await listFiles({ headers, path, query: { limit: 500 } }));
const deviceId = randomUUID();

for (const name of [
  'Meeting',
  'Empty',
  'Checklist',
  'Daily',
  'Journal',
  'Outline',
  'Project',
]) {
  const notePath = `Templates/${name}.md`;
  if (held.files.some((file) => file.path === notePath)) continue;
  const text =
    name === 'Empty' ? '' : `# ${name}\n\n- [ ] Record the next action.\n`;
  data(
    await createFile({
      headers,
      path,
      body: {
        path: notePath,
        fileId: randomUUID(),
        revisionId: randomUUID(),
        mutationId: randomUUID(),
        deviceId,
        document: firstSave(text),
      },
    }),
  );
}
