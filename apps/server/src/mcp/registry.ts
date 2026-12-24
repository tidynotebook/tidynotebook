/** The one tool registry and its contract-only execution port. */
import {
  findOperation,
  isInvitationOrMembershipPath,
  type OperationId,
} from '@tidynotebook/api-contract';
import type { OAuthAreaScope } from '@tidynotebook/core';
import type { CallToolResult, Tool } from '@modelcontextprotocol/server';
import { taskTools } from './task-tools.ts';
import { listChanges } from './change-tools.ts';
import { withNoteBatch } from './note-batches.ts';
import { publicationTools } from './publication-tools.ts';
import { readNotes } from './read-notes.ts';
import { readTools } from './read-tools.ts';
import { record } from './read-support.ts';
import { incrementalTools } from './incremental-tools.ts';
import { writeTools } from './write-tools.ts';

export type ContractInput = {
  readonly params?: Readonly<Record<string, string>>;
  readonly query?: Readonly<Record<string, string | number | boolean>>;
  readonly body?: unknown;
  /** Internal only. The dispatcher maps this observed version to If-Match. */
  readonly expectedVersion?: string;
};
export type ContractAnswer = {
  readonly status: number;
  readonly body: unknown;
};
export type ContractCall = (
  id: OperationId,
  input?: ContractInput,
) => Promise<ContractAnswer>;
/** A tool receives no SDK context, notification, logging or progress function. */
export type ToolContext = {
  readonly call: ContractCall;
  readonly grantId?: string | undefined;
  /** Whether nobody waits for the answer any more. */
  readonly clientLeft?: (() => boolean) | undefined;
};
export type McpTool = {
  readonly definition: Tool;
  readonly scope: OAuthAreaScope;
  readonly alternativeReadScope?: Extract<OAuthAreaScope, `${string}:read`>;
  readonly operations: readonly OperationId[];
  readonly run: (
    input: unknown,
    context: ToolContext,
  ) => Promise<CallToolResult>;
};

const noteWrites = writeTools.map(withNoteBatch);

function extensibleOutput(value: unknown): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    return value;
  const schema = record(value);
  if (schema.additionalProperties === false) delete schema.additionalProperties;
  if (schema.properties !== undefined)
    schema.properties = Object.fromEntries(
      Object.entries(record(schema.properties)).map(([key, child]) => [
        key,
        extensibleOutput(child),
      ]),
    );
  if (schema.items !== undefined) schema.items = extensibleOutput(schema.items);
  // Extra fields can make more than one result variant match.
  if (Array.isArray(schema.oneOf) && schema.anyOf === undefined) {
    schema.anyOf = schema.oneOf;
    delete schema.oneOf;
  }
  for (const keyword of ['anyOf', 'oneOf', 'allOf']) {
    const members = schema[keyword];
    if (Array.isArray(members)) schema[keyword] = members.map(extensibleOutput);
  }
  return schema;
}

/**
 * The answer to a call of a tool that is no longer in the list. A connected
 * client can keep an old tool list. A name here never gets a new use, and
 * `tools/checks/retired-mcp-tools.json` holds the same names.
 */
export const retiredTools: ReadonlyMap<string, string> = new Map([
  [
    'publish_note',
    'This tool is not available any more. Each published link needs a password, and an AI app cannot set one. No link was made. Tell the user to open the note in the Tidy Notebook app, select Publish and set a password.',
  ],
]);

export function createMcpTools(): readonly McpTool[] {
  return [
    ...readTools,
    readNotes,
    ...noteWrites,
    ...incrementalTools,
    ...taskTools,
    listChanges,
    ...publicationTools,
  ].map((tool) => {
    const { definition } = tool;
    if (definition.outputSchema === undefined) return tool;
    // Keep the writer's current result validation while clients with older
    // schemas are still connected. Newly discovered schemas accept additions.
    const outputSchema = {
      ...record(extensibleOutput(definition.outputSchema)),
      type: 'object' as const,
    };
    return { ...tool, definition: { ...definition, outputSchema } };
  });
}

export function checkToolRegistry(tools: readonly McpTool[]): void {
  const names = new Set<string>();
  for (const tool of tools) {
    if (names.has(tool.definition.name))
      throw new Error('A tool name occurs twice.');
    names.add(tool.definition.name);
    if (retiredTools.has(tool.definition.name))
      throw new Error('A tool uses the name of a retired tool.');
    if (tool.operations.length === 0)
      throw new Error('A tool names no operation.');
    for (const id of tool.operations) {
      const operation = findOperation(id);
      if (
        operation === undefined ||
        operation.protocol !== null ||
        !operation.security.some(
          (requirement) => 'personalApiKey' in requirement,
        )
      )
        throw new Error('A tool must name an account contract operation.');
      if (isInvitationOrMembershipPath(operation.path))
        throw new Error(
          'A tool cannot name an invitation or membership operation.',
        );
      if (
        !['get', 'head'].includes(operation.method) &&
        (!tool.scope.endsWith(':write') ||
          tool.alternativeReadScope !== undefined)
      )
        throw new Error('A write operation needs the write scope.');
    }
  }
}

/** This is the only context that reaches a registered tool. */
export function runTool(
  tool: McpTool,
  input: unknown,
  call: ContractCall,
  grantId?: string,
  clientLeft?: () => boolean,
): Promise<CallToolResult> {
  return tool.run(input, Object.freeze({ call, grantId, clientLeft }));
}
