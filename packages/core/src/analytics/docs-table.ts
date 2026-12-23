/**
 * The event table of the analytics guide, made from the catalog. A test
 * holds the guide to this text, so the guide cannot drift from the code.
 */
import { analyticsCatalog, analyticsEventNames } from './catalog.ts';
import type { PropertySpec } from './model.ts';

/** A longer list makes the table hard to read; the catalog has every value. */
const longEnum = 10;

function describeProperty(name: string, spec: PropertySpec): string {
  switch (spec.kind) {
    case 'boolean':
      return `\`${name}\` (true or false)`;
    case 'integer':
      return `\`${name}\` (${String(spec.min)} to ${String(spec.max)})`;
    case 'enum':
      return spec.values.length > longEnum
        ? `\`${name}\` (one of ${String(spec.values.length)} fixed values)`
        : `\`${name}\` (${spec.values.map((value) => `\`${value}\``).join(', ')})`;
    case 'tag':
      return `\`${name}\` (the tag of a link)`;
  }
}

function cell(text: string): string {
  return text.replaceAll('|', '\\|');
}

export function analyticsEventTable(): string {
  const rows = analyticsEventNames.map((name) => {
    const spec = analyticsCatalog[name];
    const properties = Object.entries(spec.properties)
      .map(([key, property]) => describeProperty(key, property))
      .join('; ');
    return `| \`${name}\` | ${spec.feature} | ${spec.priority.toUpperCase()} | ${spec.source} | ${spec.owner} | ${cell(spec.description)} | ${cell(properties === '' ? 'None' : properties)} |`;
  });
  return [
    '| Event | Feature | Priority | Source | Owner | Meaning | Properties |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}
