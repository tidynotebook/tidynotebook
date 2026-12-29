import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'rolldown/utils';

// Node strips types, but it does not compile JSX and it reads no stylesheet.
registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.css'))
      return { format: 'module', source: '', shortCircuit: true };
    if (!url.startsWith('file:') || !url.endsWith('.tsx'))
      return nextLoad(url, context);
    const file = fileURLToPath(url);
    const { code, map, errors } = transformSync(
      file,
      readFileSync(file, 'utf8'),
      { jsx: { runtime: 'automatic' }, sourcemap: true },
    );
    if (errors[0] !== undefined) throw new SyntaxError(errors[0].message);
    // The coverage report of Node starts a module at its first mapping. The
    // empty first line maps to the start of the file, so a comment at the top
    // does not count as open lines.
    const mapped = { ...map, mappings: `AAAA;${map?.mappings ?? ''}` };
    const encoded = Buffer.from(JSON.stringify(mapped)).toString('base64');
    return {
      format: 'module',
      source: `\n${code}\n//# sourceMappingURL=data:application/json;base64,${encoded}`,
      shortCircuit: true,
    };
  },
});
