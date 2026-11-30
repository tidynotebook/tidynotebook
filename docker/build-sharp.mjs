/** Compile the Sharp add-on against the fixed libraries. */
import { execFileSync } from 'node:child_process';
import { cp } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';

const require = createRequire('/app/apps/server/package.json');
const sharp = dirname(dirname(require.resolve('sharp')));
const buildRoot = '/native-sharp';
await cp(sharp, buildRoot, { recursive: true });
execFileSync(process.execPath, ['install/build.js'], {
  cwd: buildRoot,
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_PATH: '/app/node_modules:' + dirname(sharp),
    PATH: '/app/node_modules/.bin:' + process.env.PATH,
    PKG_CONFIG_PATH: '/target/lib/pkgconfig',
    LD_LIBRARY_PATH: '/target/lib',
    SHARP_FORCE_GLOBAL_LIBVIPS: '1',
    npm_config_nodedir: '/usr/local',
  },
});
