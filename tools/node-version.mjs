import { readFileSync } from 'node:fs';

/** Stops a command that runs on another Node than `.node-version` names. The
 * source and the tests need options that other releases refuse. */
const required = readFileSync(
  new URL('../.node-version', import.meta.url),
  'utf8',
).trim();
if (process.versions.node !== required) {
  process.stderr.write(
    `This repository needs Node ${required} (.node-version), and this shell runs Node ${process.versions.node}.\n` +
      `Select it and run the command again. With nvm: nvm install ${required}\n`,
  );
  process.exit(1);
}
