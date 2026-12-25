/** Says which fields of a refused tool call are wrong and how to correct them. */

import { parseCalendarDate } from '@tidynotebook/core';

type Fields = Readonly<Record<string, unknown>>;
type Problem =
  | { readonly kind: 'missing' | 'other'; readonly text: string }
  | {
      readonly kind: 'value';
      readonly path: string;
      readonly wanted: readonly string[];
    };

const maxProblems = 4;
const maxNames = 5;

function fieldsOf(value: unknown): Fields {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

function listOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function words(items: readonly string[], last: 'and' | 'or'): string {
  return items.length < 2
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} ${last} ${items.at(-1) ?? ''}`;
}

function firstNames(names: readonly string[]): string {
  const rest = names.length - maxNames;
  return rest > 0
    ? `${names.slice(0, maxNames).join(', ')} and ${String(rest)} more`
    : words(names, 'and');
}

function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value === 'number' && Number.isInteger(value)
    ? 'integer'
    : typeof value;
}

const formats: Readonly<
  Record<string, { test: (value: string) => boolean; example: string }>
> = {
  uuid: {
    test: (value) => /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value),
    example: 'a UUID',
  },
  date: {
    test: (value) => parseCalendarDate(value) !== null,
    example: 'a date such as 2026-01-31',
  },
  'date-time': {
    test: (value) =>
      /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(value),
    example: 'a date and time with a time zone, such as 2026-01-31T09:00:00Z',
  },
  uri: {
    test: (value) => URL.canParse(value),
    example: 'a complete web address, such as https://example.com/page',
  },
};

const patterns: Readonly<Record<string, string>> = {
  '\\.md$': 'a path that ends in .md, such as Folder/Name.md',
  '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$': 'a time such as 09:30',
  '^[^\\r\\n]+$': 'text on one line that is not empty',
};

/** What a field takes, in the words of a person. */
function wanted(schema: Fields): string {
  const format =
    typeof schema.format === 'string' ? formats[schema.format] : undefined;
  if (format !== undefined) return format.example;
  const type = listOf(schema.type)[0] ?? schema.type;
  if (type === 'object') {
    const required = listOf(schema.required).map(String);
    const names =
      required.length > 0 ? required : Object.keys(fieldsOf(schema.properties));
    return names.length === 0
      ? 'an object'
      : `an object with ${words(names, required.length > 0 ? 'and' : 'or')}`;
  }
  if (type === 'array') return 'an array';
  if (type === 'integer') return 'a whole number';
  if (type === 'boolean') return 'true or false';
  return 'text';
}

const other = (text: string): Problem => ({ kind: 'other', text });

/** The only value that a field takes, or undefined when it takes others. */
function fixedOf(variant: Fields, name: string): unknown {
  const field = fieldsOf(fieldsOf(variant.properties)[name]);
  const values = listOf(field.enum);
  return field.const ?? (values.length === 1 ? values[0] : undefined);
}

/** The field whose fixed value selects one of the variants. */
function selectorOf(variants: readonly Fields[]): string | undefined {
  return listOf(variants[0]?.required)
    .map(String)
    .find((name) =>
      variants.every(
        (variant) =>
          fixedOf(variant, name) !== undefined &&
          listOf(variant.required).includes(name),
      ),
    );
}

type Variant = {
  readonly required: readonly string[];
  readonly problems: readonly Problem[];
};

/** What completes the variants that have the most of the given fields. */
function missingOf(
  variants: readonly Variant[],
  value: Fields,
): readonly Problem[] {
  const given = variants.map(
    ({ required }) =>
      required.filter((name) => Object.hasOwn(value, name)).length,
  );
  const most = Math.max(...given);
  const started = variants.filter((_, index) => given[index] === most);
  const [only] = started;
  if (only !== undefined && started.length === 1) return only.problems;
  const names = started.map(({ problems }) => problems.map(textOf));
  const common = (names[0] ?? []).filter((name) =>
    names.every((set) => set.includes(name)),
  );
  const rest = names.map((set) => set.filter((name) => !common.includes(name)));
  const sets = [...new Set(rest.map(firstNames))];
  const all = common.map((text): Problem => ({ kind: 'missing', text }));
  if (rest.some((set) => set.length === 0)) return all;
  return rest.every((set) => set.length === 1)
    ? [...all, { kind: 'missing', text: words(sets, 'or') }]
    : [...all, other(`Add one of these sets of fields: ${sets.join('; ')}.`)];
}

/** A variant that is only a choice stands for the variants inside it. */
function variantsOf(schema: Fields): readonly Fields[] {
  return [...listOf(schema.oneOf), ...listOf(schema.anyOf)]
    .map(fieldsOf)
    .flatMap((variant) => {
      const inner =
        variant.properties === undefined && variant.required === undefined
          ? variantsOf(variant)
          : [];
      return inner.length === 0 ? [variant] : inner;
    });
}

function variantProblems(
  variants: readonly Fields[],
  value: unknown,
  path: string,
  exclusive: boolean,
): readonly Problem[] {
  const selector = selectorOf(variants);
  if (selector !== undefined) {
    const chosen = variants.filter(
      (variant) => fixedOf(variant, selector) === fieldsOf(value)[selector],
    );
    const [only] = chosen;
    if (only !== undefined && chosen.length === 1)
      return problemsOf(only, value, path);
    if (only === undefined)
      return [
        other(
          `Set ${nameIn(path, selector)} to ${words(
            variants.map((variant) =>
              JSON.stringify(fixedOf(variant, selector)),
            ),
            'or',
          )}.`,
        ),
      ];
  }
  const each = variants.map((variant): Variant => ({
    required: listOf(variant.required).map(String),
    problems: problemsOf(variant, value, path),
  }));
  const matching = each.filter(({ problems }) => problems.length === 0);
  if (matching.length === 1) return [];
  if (matching.length > 1) {
    const names = [...new Set(matching.flatMap(({ required }) => required))];
    return names.length < 2 || !exclusive
      ? []
      : [other(`Give only one of ${words(names, 'or')}.`)];
  }
  const incomplete = each.filter(({ problems }) =>
    problems.every(({ kind }) => kind === 'missing'),
  );
  if (incomplete.length > 0) return missingOf(incomplete, fieldsOf(value));
  const least = Math.min(...each.map(({ problems }) => problems.length));
  const best = each.filter(({ problems }) => problems.length === least);
  const closest = best.flatMap(({ problems }) => problems);
  const [nearest] = closest;
  if (least === 1 && nearest?.kind === 'value') {
    const same = closest.flatMap((problem) =>
      problem.kind === 'value' && problem.path === nearest.path
        ? problem.wanted
        : [],
    );
    return [{ ...nearest, wanted: [...new Set(same)] }];
  }
  return best[0]?.problems ?? [];
}

function textOf(problem: Problem): string {
  if (problem.kind !== 'value') return problem.text;
  const value = words(problem.wanted, 'or');
  return problem.path === ''
    ? `Give ${value}.`
    : `The value of ${problem.path} must be ${value}.`;
}

function nameIn(path: string, name: string): string {
  return path === '' ? name : `${path}.${name}`;
}

function objectProblems(
  schema: Fields,
  value: Fields,
  path: string,
): readonly Problem[] {
  const properties = fieldsOf(schema.properties);
  const missing = listOf(schema.required)
    .map(String)
    .filter((name) => !Object.hasOwn(value, name))
    .map((name): Problem => ({ kind: 'missing', text: nameIn(path, name) }));
  const unknown =
    schema.additionalProperties === false
      ? Object.keys(value).filter((name) => !Object.hasOwn(properties, name))
      : [];
  return [
    ...missing,
    ...(unknown.length === 0
      ? []
      : [
          other(
            `Remove ${firstNames(
              unknown.map((name) => nameIn(path, name.slice(0, 40))),
            )}. The fields are ${words(Object.keys(properties), 'and')}.`,
          ),
        ]),
    ...Object.entries(properties).flatMap(([name, child]) =>
      Object.hasOwn(value, name)
        ? problemsOf(fieldsOf(child), value[name], nameIn(path, name))
        : [],
    ),
  ];
}

function stringProblem(schema: Fields, value: string): string | null {
  const format =
    typeof schema.format === 'string' ? formats[schema.format] : undefined;
  if (format !== undefined && !format.test(value)) return format.example;
  if (
    typeof schema.pattern === 'string' &&
    !new RegExp(schema.pattern, 'u').test(value)
  )
    return patterns[schema.pattern] ?? 'text of the permitted form';
  if (typeof schema.minLength === 'number' && value.length < schema.minLength)
    return 'text that is not empty';
  return typeof schema.maxLength === 'number' && value.length > schema.maxLength
    ? `text of at most ${String(schema.maxLength)} characters`
    : null;
}

function numberProblem(schema: Fields, value: number): string | null {
  if (typeof schema.minimum === 'number' && value < schema.minimum)
    return `a number from ${String(schema.minimum)}`;
  return typeof schema.maximum === 'number' && value > schema.maximum
    ? `a number of at most ${String(schema.maximum)}`
    : null;
}

function arrayProblem(schema: Fields, items: number): string | null {
  if (typeof schema.minItems === 'number' && items < schema.minItems)
    return `an array of at least ${String(schema.minItems)}`;
  return typeof schema.maxItems === 'number' && items > schema.maxItems
    ? `an array of at most ${String(schema.maxItems)}`
    : null;
}

function valueProblem(schema: Fields, value: unknown): string | null {
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  const type = typeOf(value);
  if (
    schema.type !== undefined &&
    !types.includes(type) &&
    !(type === 'integer' && types.includes('number'))
  )
    return wanted(schema);
  if (typeof value === 'string') return stringProblem(schema, value);
  if (typeof value === 'number') return numberProblem(schema, value);
  return Array.isArray(value) ? arrayProblem(schema, value.length) : null;
}

function problemsOf(
  schema: Fields,
  value: unknown,
  path: string,
): readonly Problem[] {
  const fixed =
    schema.const === undefined ? listOf(schema.enum) : [schema.const];
  if (fixed.length > 0)
    return fixed.includes(value)
      ? []
      : [
          {
            kind: 'value',
            path,
            wanted: fixed.map((one) => JSON.stringify(one)),
          },
        ];
  const wrong = valueProblem(schema, value);
  if (wrong !== null) return [{ kind: 'value', path, wanted: [wrong] }];
  const variants = variantsOf(schema).filter(({ type }) => type !== 'null');
  if (value === null && variants.length < variantsOf(schema).length) return [];
  return [
    ...(typeOf(value) === 'object' &&
    (schema.properties !== undefined || schema.required !== undefined)
      ? objectProblems(schema, fieldsOf(value), path)
      : []),
    ...(variants.length === 0
      ? []
      : variantProblems(variants, value, path, schema.anyOf === undefined)),
    ...(Array.isArray(value) && schema.items !== undefined
      ? value
          .slice(0, 100)
          .flatMap((item: unknown, index) =>
            problemsOf(
              fieldsOf(schema.items),
              item,
              `${path}[${String(index)}]`,
            ),
          )
      : []),
  ];
}

/** The correction of a refused input, or an empty text when none is clear. */
export function inputProblem(schema: Fields, input: unknown): string {
  const problems = problemsOf(schema, input, '');
  const missing = problems.filter(({ kind }) => kind === 'missing').map(textOf);
  const others = problems.filter(({ kind }) => kind !== 'missing').map(textOf);
  return [
    ...(missing.length === 0
      ? []
      : [`Add ${firstNames([...new Set(missing)])}.`]),
    ...new Set(others),
  ]
    .slice(0, maxProblems)
    .join(' ');
}
