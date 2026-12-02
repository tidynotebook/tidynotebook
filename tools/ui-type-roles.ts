import { readFileSync } from 'node:fs';

type TypeRole = { size: number; line: number; weight: number };
type TypeRoles = Record<string, TypeRole>;

function pixels(value: string) {
  const size = Number.parseFloat(value);
  if (value.endsWith('rem')) return size * 16;
  if (value.endsWith('px')) return size;
  throw new Error(`Invalid UI type length: ${value}`);
}

export function readUiTypeRoles(css: string) {
  const roles: TypeRoles = {};
  for (const [, name, size, line, weight] of css.matchAll(
    /--text-([a-z-]+):\s*([\d.]+(?:rem|px));\s*--text-\1--line-height:\s*([\d.]+(?:rem|px));\s*--text-\1--font-weight:\s*(\d+);/g,
  )) {
    if (name && size && line && weight)
      roles[name] = {
        size: pixels(size),
        line: pixels(line),
        weight: Number(weight),
      };
  }
  if (!Object.keys(roles).length) throw new Error('Missing UI type roles.');
  return roles;
}

export const uiTypeRoles = readUiTypeRoles(
  readFileSync(
    new URL('../apps/web/src/tailwind.css', import.meta.url),
    'utf8',
  ),
);
