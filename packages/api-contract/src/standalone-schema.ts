import { sharedDefinitions } from './generated/contract.ts';

// MCP clients receive a schema without the server's shared AJV registry.
export function standaloneContractSchema(
  value: unknown,
  parents: readonly string[] = [],
): unknown {
  if (Array.isArray(value))
    return value.map((item) => standaloneContractSchema(item, parents));
  if (!value || typeof value !== 'object') return value;
  const entries = Object.entries(value);
  const object: Record<string, unknown> = Object.fromEntries(entries);
  const ref = object['$ref'];
  let base: Record<string, unknown> = {};
  if (typeof ref === 'string') {
    const prefix = String(sharedDefinitions.$id) + '#/$defs/';
    if (!ref.startsWith(prefix) || parents.includes(ref))
      throw new Error(
        'Cannot include this contract reference in a tool schema.',
      );
    const target: unknown = sharedDefinitions.$defs?.[ref.slice(prefix.length)];
    if (!target) throw new Error('The contract reference is missing.');
    const expanded = standaloneContractSchema(target, [...parents, ref]);
    if (!expanded || typeof expanded !== 'object' || Array.isArray(expanded))
      throw new Error('The contract reference is not an object.');
    base = Object.fromEntries(Object.entries(expanded));
  }
  return {
    ...base,
    ...Object.fromEntries(
      entries
        .filter(([key]) => key !== '$ref' && key !== '$schema')
        .map(([key, item]) => [key, standaloneContractSchema(item, parents)]),
    ),
  };
}
