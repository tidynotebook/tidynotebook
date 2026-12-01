import { defineConfig, mergeConfig } from 'vite';
import webConfig from './vite.config.ts';

export default defineConfig((env) =>
  mergeConfig(webConfig(env), {
    optimizeDeps: {
      entries: ['tests/browser/fixtures/*.html'],
      // The first phone Find options click loads this dependency. Optimizing
      // it at startup keeps Vite from reloading the fixture during that click.
      include: ['react-dom/client'],
    },
    server: { strictPort: true },
  }),
);
