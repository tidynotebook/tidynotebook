import '../node-version.mjs';

// Another release of Node cannot load these modules, so the check runs first.
await import('../tsx-hook.mjs');
const { main } = await import('./dev/main.ts');
await main(process.argv.slice(2));
