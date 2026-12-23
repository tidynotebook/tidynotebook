import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { oauthScopes } from '@tidynotebook/core';
import { createMcpTools } from './registry.ts';

const tools = createMcpTools('https://pages.notes.invalid');
const toolNames = new Set(tools.map(({ definition }) => definition.name));

async function packageFile(name: string): Promise<unknown> {
  return JSON.parse(
    await readFile(
      new URL(
        `../../../../integrations/tidy-notebook/${name}`,
        import.meta.url,
      ),
      'utf8',
    ),
  );
}

function entries(value: unknown): [string, unknown][] {
  return value !== null && typeof value === 'object'
    ? Object.entries(value)
    : [];
}

function field(value: unknown, key: string): unknown {
  return entries(value).find(([name]) => name === key)?.[1];
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry) => typeof entry === 'string')
    : [];
}

/** Each client's OAuth block, with every scope that the block requests. */
async function requestedScopes(): Promise<Map<string, Set<string>>> {
  const clients = new Map<string, Set<string>>();
  const mcp = await packageFile('mcp.json');
  for (const [server, config] of entries(field(mcp, 'mcpServers')))
    for (const [client, extension] of entries(field(config, 'extensions'))) {
      const auth = field(extension, 'auth');
      if (auth === undefined) continue;
      clients.set(
        `${server} ${client}`,
        new Set(
          entries(auth)
            .filter(([key]) => /scopes$/i.test(key))
            .flatMap(([, scopes]) => strings(scopes)),
        ),
      );
    }
  return clients;
}

type ReviewCase = { readonly prompt: string; readonly tools: string[] };

async function positiveReviewCases(): Promise<Map<string, ReviewCase[]>> {
  const clients = new Map<string, ReviewCase[]>();
  const plugin = await packageFile('plugin.json');
  for (const [client, extension] of entries(field(plugin, 'extensions'))) {
    const positive = field(
      field(field(extension, 'review'), 'test_cases'),
      'positive',
    );
    if (!Array.isArray(positive)) continue;
    clients.set(
      client,
      positive.map((entry) => {
        const triggered = field(entry, 'tools_triggered');
        return {
          prompt: String(field(entry, 'prompt')),
          tools: (typeof triggered === 'string'
            ? triggered.split(',')
            : strings(triggered)
          )
            .map((name) => name.trim())
            .filter((name) => name !== ''),
        };
      }),
    );
  }
  return clients;
}

await test('each plugin client requests a scope for every tool and only scopes that the server supports', async () => {
  const clients = await requestedScopes();
  assert.ok(clients.size > 0, 'The plugin declares no OAuth client.');
  for (const [client, scopes] of clients) {
    for (const scope of scopes)
      assert.ok(
        oauthScopes.some((supported) => supported === scope),
        `${client} requests ${scope}, which the server does not support.`,
      );
    for (const tool of tools)
      assert.ok(
        scopes.has(tool.scope) ||
          (tool.alternativeReadScope !== undefined &&
            scopes.has(tool.alternativeReadScope)),
        `${client} requests no scope for ${tool.definition.name}, which needs ${tool.scope}.`,
      );
  }
});

await test('the plugin skill names every server tool and no other tool', async () => {
  const skill = await readFile(
    new URL(
      '../../../../integrations/tidy-notebook/skills/tidy-notebook/SKILL.md',
      import.meta.url,
    ),
    'utf8',
  );
  const named = new Set(
    [...skill.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map(([, name]) => name),
  );
  assert.deepEqual(named, toolNames);
});

await test('each positive review case names existing tools that every plan allows', async () => {
  const clients = await positiveReviewCases();
  assert.ok(clients.size > 0, 'The plugin declares no review cases.');
  const planLimited = new Map(
    tools.flatMap(({ definition, planFeature }) =>
      planFeature === undefined ? [] : [[definition.name, planFeature]],
    ),
  );
  assert.equal(planLimited.get('publish_note'), 'publishing');
  for (const [client, cases] of clients)
    for (const { prompt, tools: named } of cases) {
      assert.ok(named.length > 0, `${client} case "${prompt}" names no tool.`);
      for (const name of named) {
        assert.ok(
          toolNames.has(name),
          `${client} case "${prompt}" names ${name}, which is not a server tool.`,
        );
        assert.ok(
          !planLimited.has(name),
          `${client} case "${prompt}" uses ${name}, which needs the ${planLimited.get(name)} plan feature. A free plan account refuses it.`,
        );
      }
    }
});
