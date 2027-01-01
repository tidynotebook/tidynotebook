/**
 * API reference pages from the merged OpenAPI document of the client.
 *
 * This module reads data and returns Markdown. It has no endpoint list, no
 * credential matrix, no transport, and no renderer. Tables name the fields, the
 * parameters and the answers in words, and links lead to the definitions. The
 * complete definition follows each of them as JSON in a closed question.
 */
import { headingSlug } from '@tidynotebook/markdown';
import {
  apiReferenceFile,
  readGuidePage,
  type GuideEntry,
  type GuidePage,
} from './guide.ts';
import { apiDocumentFile } from './links.ts';

type Json = Record<string, unknown>;

/** The generated pages, the overview first, and the entries of the others. */
export type ApiReference = {
  readonly pages: readonly GuidePage[];
  readonly entries: readonly GuideEntry[];
};

export { apiDocumentFile, apiDownload } from './links.ts';

const methods = new Set([
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
]);

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function record(value: unknown, where: string): Json {
  if (!isRecord(value))
    throw new Error(`API reference: ${where} must be an object.`);
  return value;
}

function text(value: unknown, where: string): string {
  if (typeof value !== 'string')
    throw new Error(`API reference: ${where} must be text.`);
  return value;
}

function list(value: unknown, where: string): readonly unknown[] {
  if (!Array.isArray(value))
    throw new Error(`API reference: ${where} must be a list.`);
  return value;
}

/** The mark of an operation that the app alone uses. */
const internalExtension = 'x-notesapp-internal';

/** The document without the operations that the app alone uses. */
export function publicDocument(value: unknown): Json {
  const document = record(value, 'the document');
  const paths = Object.entries(record(document.paths, 'paths')).flatMap(
    ([path, raw]) => {
      const item = Object.entries(record(raw, path)).filter(
        ([, operation]) =>
          !isRecord(operation) || operation[internalExtension] !== true,
      );
      return item.some(([method]) => methods.has(method)) ||
        '$ref' in record(raw, path)
        ? [[path, Object.fromEntries(item)]]
        : [];
    },
  );
  return { ...document, paths: Object.fromEntries(paths) };
}

/** A JSON pointer, with a loud refusal for an external or missing target. */
function pointer(document: Json, reference: string): unknown {
  if (!reference.startsWith('#/'))
    throw new Error(`API reference: external reference ${reference}.`);
  let value: unknown = document;
  for (const part of reference.slice(2).split('/')) {
    const key = part.replaceAll('~1', '/').replaceAll('~0', '~');
    const object = record(value, reference);
    if (!(key in object))
      throw new Error(`API reference: missing reference ${reference}.`);
    value = object[key];
  }
  return value;
}

/** Resolve non-schema reference objects. Schemas keep their references. */
function target(
  document: Json,
  value: unknown,
  seen = new Set<string>(),
): Json {
  const object = record(value, 'reference target');
  if (typeof object.$ref !== 'string') return object;
  if (seen.has(object.$ref))
    throw new Error(`API reference: reference cycle ${object.$ref}.`);
  seen.add(object.$ref);
  const { $ref, ...siblings } = object;
  return { ...target(document, pointer(document, $ref), seen), ...siblings };
}

/** Plain text inside a Markdown label, heading, or table cell. */
function label(value: string): string {
  return value.replace(/\s+/g, ' ').replace(/[\\`*_{}[\]<>|#]/g, '\\$&');
}

/** A code fence that cannot be closed by contract text. */
function code(value: unknown): string {
  const body = JSON.stringify(value, null, 2);
  const longest = Math.max(
    2,
    ...[...body.matchAll(/`+/g)].map((match) => match[0].length),
  );
  const fence = '`'.repeat(longest + 1);
  return `${fence}json\n${body}\n${fence}`;
}

/** The complete definition, closed until a reader opens it. */
function definition(value: unknown): string {
  return `<details>\n<summary>Full definition in JSON</summary>\n\n${code(value)}\n\n</details>`;
}

/** Contract text inside one table cell. */
function cell(value: unknown): string {
  return typeof value === 'string'
    ? value.replace(/\s+/g, ' ').trim().replace(/\\?\|/g, '\\|')
    : '';
}

function table(head: readonly string[], rows: readonly string[][]): string {
  return [head, head.map(() => '---'), ...rows]
    .map((row) => `| ${row.join(' | ')} |`)
    .join('\n');
}

/** A word that starts a sentence or a name of the contents. */
function capital(value: string): string {
  return value === 'mcp'
    ? 'MCP'
    : `${value[0]?.toUpperCase() ?? ''}${value.slice(1)}`;
}

const schemasIntroduction =
  'The shapes of the request and response bodies of the API. Look up a schema to see its fields, their types and which of them are optional.';

/** The words of a JSON type. */
const typeNames: Readonly<Record<string, string>> = {
  string: 'text',
  integer: 'whole number',
  number: 'number',
  boolean: 'true or false',
  null: 'null',
  object: 'object',
  array: 'list',
};

function plural(count: string, name: string): string {
  return `${count} ${name}${count === '1' ? '' : 's'}`;
}

/** The limits that a caller needs to write a value. */
function limits(schema: Json): readonly string[] {
  const words: readonly (readonly [string, (value: string) => string])[] = [
    ['minLength', (value) => `at least ${plural(value, 'character')}`],
    ['maxLength', (value) => `at most ${plural(value, 'character')}`],
    ['minimum', (value) => `${value} or more`],
    ['maximum', (value) => `${value} or less`],
    ['minItems', (value) => `at least ${plural(value, 'item')}`],
    ['maxItems', (value) => `at most ${plural(value, 'item')}`],
    ['default', (value) => `default \`${value}\``],
  ];
  return words.flatMap(([name, say]) => {
    const value = schema[name];
    return typeof value === 'number' ||
      typeof value === 'boolean' ||
      (typeof value === 'string' && !value.includes('`'))
      ? [say(String(value))]
      : [];
  });
}

/** One schema in words, with a link for each named schema. */
function shapeOf(document: Json, value: unknown, schemas: GuidePage): string {
  if (!isRecord(value)) return 'any value';
  const each = (parts: unknown, joint: string): string =>
    [
      ...new Set(
        list(parts, 'schema parts').map((part) =>
          shapeOf(document, part, schemas),
        ),
      ),
    ].join(joint);
  if (value.$ref !== undefined)
    return schemaLinks(document, { $ref: value.$ref }, schemas);
  if (value.allOf !== undefined) return each(value.allOf, ' and ');
  const options = value.oneOf ?? value.anyOf;
  if (options !== undefined) return each(options, ' or ');
  const choices = value.const === undefined ? value.enum : [value.const];
  if (choices !== undefined)
    return list(choices, 'enum')
      .map((choice) => `\`${String(choice)}\``)
      .join(' or ');
  const types = Array.isArray(value.type) ? value.type : [value.type];
  const name = types
    .map((type) =>
      type === 'array' && value.items !== undefined
        ? `list of ${shapeOf(document, value.items, schemas)}`
        : value.format === 'date-time' && type === 'string'
          ? 'date and time'
          : (typeNames[String(type)] ?? 'any value'),
    )
    .join(' or ');
  return [name, ...limits(value)].join(', ');
}

/** The fields of one object, or its shape in words. */
function schemaSections(
  document: Json,
  shape: unknown,
  schemas: GuidePage,
): readonly string[] {
  const schema = record(shape, 'schema');
  const parts =
    schema.description === undefined ? [] : [cell(schema.description)];
  const fields = Object.entries(
    record(schema.properties ?? {}, 'schema properties'),
  );
  if (fields.length === 0) {
    parts.push(`Type: ${shapeOf(document, schema, schemas)}.`);
    return parts;
  }
  const required = new Set(list(schema.required ?? [], 'required fields'));
  parts.push(
    table(
      ['Field', 'Meaning', 'Type'],
      fields.map(([name, field]) => [
        `\`${name}\``,
        isRecord(field) ? cell(field.description) : '',
        `${shapeOf(document, field, schemas)}${required.has(name) ? '' : ' (optional)'}`,
      ]),
    ),
  );
  return parts;
}

/** The bodies of a request or an answer, by their media type. */
function bodyOf(document: Json, body: Json, schemas: GuidePage): string {
  const media = Object.entries(record(body.content ?? {}, 'content'));
  return media
    .map(([name, raw]) => {
      const { schema } = record(raw, 'media type');
      const shape =
        schema === undefined ? '' : shapeOf(document, schema, schemas);
      return name === 'application/json'
        ? shape
        : `\`${name}\`${shape === '' ? '' : ` ${shape}`}`;
    })
    .join(' or ');
}

function page(
  file: string,
  name: string,
  sections: readonly string[],
): GuidePage {
  return readGuidePage(
    file,
    [`# ${label(name)}`, '', ...sections, ''].join('\n\n'),
  );
}

/** The actual heading identifier, including the renderer's duplicate suffix. */
function heading(page: GuidePage, name: string): string {
  const found = page.headings.find((entry) => entry.text === name);
  if (found === undefined)
    throw new Error(`API reference: no heading for ${name}.`);
  return `#${found.id.slice('user-content-'.length)}`;
}

/** All schema references in one shape, with their target checked. */
function schemaLinks(
  document: Json,
  value: unknown,
  schemas: GuidePage,
): string {
  const names = new Set<string>();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (!isRecord(node)) return;
    if (typeof node.$ref === 'string') {
      pointer(document, node.$ref);
      const prefix = '#/components/schemas/';
      if (node.$ref.startsWith(prefix))
        names.add(
          node.$ref
            .slice(prefix.length)
            .replaceAll('~1', '/')
            .replaceAll('~0', '~'),
        );
    }
    Object.values(node).forEach(visit);
  };
  visit(value);
  return [...names]
    .sort()
    .map(
      (name) =>
        `[${label(name)}](${`${schemas.file}${heading(schemas, name)}`})`,
    )
    .join(', ');
}

/** Security alternatives preserve OR between rows and AND within a row. */
function security(value: unknown, overview: GuidePage): string {
  const alternatives = list(value, 'security');
  if (alternatives.length === 0)
    return 'No security scheme is declared. See the operation description.';
  return [
    'Use one of these options:',
    ...alternatives.map((alternative) => {
      const required = record(alternative, 'security requirement');
      const entries = Object.entries(required);
      if (entries.length === 0) return '- No security scheme is declared.';
      return `- ${entries
        .map(([name, scopes]) => {
          const link = `[${label(name)}](${`${overview.file}${heading(overview, name)}`})`;
          const names = list(scopes, `${name} scopes`).map((scope) =>
            text(scope, 'scope'),
          );
          return `${link}${names.length === 0 ? '' : ` with scopes ${names.map(label).join(', ')}`}`;
        })
        .join(' + ')}`;
    }),
  ].join('\n');
}

/** Parameters of the path and operation, with operation overrides by name/in. */
function parameters(
  document: Json,
  item: Json,
  operation: Json,
): readonly Json[] {
  const found = new Map<string, Json>();
  for (const raw of [
    ...list(item.parameters ?? [], 'path parameters'),
    ...list(operation.parameters ?? [], 'operation parameters'),
  ]) {
    const parameter = target(document, raw);
    found.set(
      `${text(parameter.in, 'parameter location')}:${text(parameter.name, 'parameter name')}`,
      parameter,
    );
  }
  return [...found.values()];
}

/** One tag page, including every request and response in contract order. */
function operationSections(
  document: Json,
  path: string,
  method: string,
  item: Json,
  operation: Json,
  overview: GuidePage,
  schemas: GuidePage,
): readonly string[] {
  const id = text(operation.operationId, 'operationId');
  const parts = [
    `## ${label(id)}`,
    `\`${method.toUpperCase()} ${path}\``,
    text(operation.summary, `${id} summary`),
    text(operation.description, `${id} description`),
  ];
  if (operation.deprecated === true)
    parts.push('This operation is deprecated.');
  parts.push(
    '### Authentication',
    security(operation.security ?? document.security ?? [], overview),
  );
  const params = parameters(document, item, operation);
  if (params.length > 0)
    parts.push(
      '### Parameters',
      table(
        ['Name', 'Meaning', 'Type'],
        params.map((parameter) => [
          `\`${text(parameter.name, 'parameter name')}\``,
          cell(parameter.description),
          `${shapeOf(document, parameter.schema, schemas)}, in the ${text(parameter.in, 'parameter location')}${parameter.required === true ? '' : ' (optional)'}`,
        ]),
      ),
    );
  const body =
    operation.requestBody === undefined
      ? undefined
      : target(document, operation.requestBody);
  if (body !== undefined)
    parts.push(
      '### Request body',
      ...(body.description === undefined ? [] : [cell(body.description)]),
      `Send ${bodyOf(document, body, schemas)}.`,
    );
  const responses = Object.entries(
    record(operation.responses, `${id} responses`),
  ).map(([status, raw]) => [status, target(document, raw)] as const);
  parts.push(
    '### Responses',
    table(
      ['Status', 'Meaning', 'Body'],
      responses.map(([status, response]) => [
        label(status),
        cell(text(response.description, `${id} ${status} description`)),
        bodyOf(document, response, schemas),
      ]),
    ),
    definition({
      ...(params.length === 0 ? {} : { parameters: params }),
      ...(body === undefined ? {} : { requestBody: body }),
      responses: Object.fromEntries(responses),
    }),
  );
  return parts;
}

/** Generate the complete reference with no file access. */
export function apiReference(value: unknown): ApiReference {
  const document = record(value, 'OpenAPI document');
  if (
    typeof document.openapi !== 'string' ||
    !document.openapi.startsWith('3.1.')
  )
    throw new Error('API reference: OpenAPI 3.1 is required.');
  const components = record(document.components, 'components');
  const schemaEntries = Object.entries(record(components.schemas, 'schemas'));
  const schemas = page('api-schemas.md', 'API schemas', [
    schemasIntroduction,
    ...schemaEntries.flatMap(([name, shape]) => [
      `## ${label(name)}`,
      code(shape),
    ]),
  ]);
  // Links follow the heading ids that the shared parser actually assigned.
  const schemasWithLinks = page('api-schemas.md', 'API schemas', [
    schemasIntroduction,
    ...schemaEntries.flatMap(([name, shape]) => [
      `## ${label(name)}`,
      ...schemaSections(document, shape, schemas),
      definition(shape),
    ]),
  ]);
  const schemeEntries = Object.entries(
    record(components.securitySchemes ?? {}, 'security schemes'),
  );
  const servers = list(document.servers ?? [], 'servers');
  const overview = page(apiReferenceFile, 'API reference', [
    text(record(document.info, 'info').description, 'API description'),
    `[Download OpenAPI JSON](../../${apiDocumentFile}).`,
    ...(servers.length === 0
      ? []
      : [
          '## Server address',
          ...servers.flatMap((raw) => {
            const server = record(raw, 'server');
            return [
              `\`${text(server.url, 'server url')}\``,
              ...(server.description === undefined
                ? []
                : [text(server.description, 'server description')]),
              definition(server),
            ];
          }),
        ]),
    '## Authentication',
    ...schemeEntries.flatMap(([name, raw]) => {
      const scheme = target(document, raw);
      return [
        `### ${label(name)}`,
        text(scheme.description, `${name} description`),
        ...(scheme.type === 'http' && scheme.scheme === 'bearer'
          ? ['```http\nAuthorization: Bearer <key>\n```']
          : []),
        definition(scheme),
      ];
    }),
  ]);
  const tags = list(document.tags, 'tags').map((raw) => record(raw, 'tag'));
  const byTag = new Map<string, string[]>();
  for (const tag of tags) byTag.set(text(tag.name, 'tag name'), []);
  const seen = new Set<string>();
  for (const [path, raw] of Object.entries(record(document.paths, 'paths'))) {
    const item = target(document, raw);
    for (const [method, rawOperation] of Object.entries(item)) {
      if (!methods.has(method)) continue;
      const operation = record(rawOperation, `${method} ${path}`);
      const id = text(operation.operationId, 'operationId');
      if (seen.has(id))
        throw new Error(`API reference: duplicate operation ${id}.`);
      seen.add(id);
      const tag = text(list(operation.tags, `${id} tags`)[0], `${id} tag`);
      const sections = byTag.get(tag);
      if (sections === undefined)
        throw new Error(`API reference: unknown tag ${tag}.`);
      sections.push(
        ...operationSections(
          document,
          path,
          method,
          item,
          operation,
          overview,
          schemas,
        ),
      );
    }
  }
  const pages = [
    overview,
    ...tags.map((tag) => {
      const name = text(tag.name, 'tag name');
      return page(
        `api-reference-${headingSlug(name)}.md`,
        `${capital(name)} API`,
        [
          text(tag.description, `${name} description`),
          ...(byTag.get(name) ?? []),
        ],
      );
    }),
    schemasWithLinks,
  ];
  if (new Set(pages.map((entry) => entry.file)).size !== pages.length)
    throw new Error('API reference: page names collide.');
  const entries = pages.slice(1).map((entry) => ({
    file: entry.file,
    title: capital(entry.title.replace(/^API | API$/, '')),
    summary: entry.description,
  }));
  const completeOverview = readGuidePage(
    overview.file,
    `${overview.source}\n## Operations\n\n${entries
      .map(
        (entry) =>
          `- [${label(entry.title)}](${entry.file}) - ${cell(entry.summary)}`,
      )
      .join('\n')}\n`,
  );
  return { pages: [completeOverview, ...pages.slice(1)], entries };
}
