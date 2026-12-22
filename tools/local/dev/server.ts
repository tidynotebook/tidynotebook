/** Runs the server from source and reports to `pnpm dev` what it loads. */
import './end-with-parent.ts';
import { registerHooks } from 'node:module';
import process from 'node:process';

registerHooks({
  load(url, context, nextLoad) {
    if (url.startsWith('file:') && !url.includes('/node_modules/'))
      process.send?.({ loaded: url });
    return nextLoad(url, context);
  },
});

const { main } = await import('../../../apps/server/src/main.ts');
await main({ webDist: null });
process.send?.({ ready: true });
