/** Runs the server from source and reports to `pnpm dev` what it loads. */
import { registerHooks } from 'node:module';
import process from 'node:process';

registerHooks({
  load(url, context, nextLoad) {
    if (url.startsWith('file:') && !url.includes('/node_modules/'))
      process.send?.({ loaded: url });
    return nextLoad(url, context);
  },
});

// The channel closes when `pnpm dev` ends for any reason, so no server stays
// on the ports of the worktree.
process.once('disconnect', () => process.kill(process.pid, 'SIGTERM'));
process.channel?.unref();

const { main } = await import('../../apps/server/src/main.ts');
await main({ webDist: null });
process.send?.({ ready: true });
