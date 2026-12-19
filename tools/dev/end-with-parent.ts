/** Stops a server when the command that started it ends for any reason, so no
 * server stays on the ports of a worktree. */
import process from 'node:process';

process.once('disconnect', () => process.kill(process.pid, 'SIGTERM'));
process.channel?.unref();
