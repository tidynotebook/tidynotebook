import { readFileSync } from 'node:fs';

type TypeRole = { size: number; line: number; weight: number };
type TypeRoles = Record<string, TypeRole>;

function pixels(value: string) {
  const parsed = /^(\d+(?:\.\d+)?)(rem|px)$/.exec(value);
  if (!parsed) throw new Error(`Invalid UI type length: ${value}`);
  return Number(parsed[1]) * (parsed[2] === 'rem' ? 16 : 1);
}

export function readUiTypeRoles(css: string) {
  const declarations = new Map<string, string>();
  const names = new Set<string>();
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, block] of source.matchAll(
    /@theme(?:\s+[a-z-]+)*\s*\{([^{}]*)\}/g,
  )) {
    for (const [, property, name, value] of (block ?? '').matchAll(
      /(--text-([a-z]+(?:-[a-z]+)*)(?:--(?:line-height|font-weight))?)\s*:\s*([^;]*)(?:;|$)/g,
    )) {
      if (!property || !name || value === undefined) continue;
      if (name === 'note' || name.startsWith('note-')) continue;
      declarations.set(property, value.trim());
      names.add(name);
    }
  }
  if (names.size === 0) throw new Error('Missing UI type roles.');
  const roles: TypeRoles = {};
  for (const name of names) {
    const token = `--text-${name}`;
    const size = declarations.get(token);
    const line = declarations.get(`${token}--line-height`);
    const weight = declarations.get(`${token}--font-weight`);
    if (!size || !line || !weight || !/^\d+$/.test(weight))
      throw new Error(`Incomplete or invalid UI type role: ${name}`);
    roles[name] = {
      size: pixels(size),
      line: pixels(line),
      weight: Number(weight),
    };
  }
  return roles;
}

export const uiTypeRoles = readUiTypeRoles(
  readFileSync(
    new URL('../../apps/web/src/tailwind.css', import.meta.url),
    'utf8',
  ),
);
