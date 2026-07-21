import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

const sharedAlias = {
  '@ponte/shared': resolve(__dirname, '../../packages/shared/src/index.ts'),
};

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['@ponte/shared'] })],
    resolve: { alias: sharedAlias },
    define: {
      // Shell env vars don't reach the Electron main process through turbo/electron-vite;
      // bake PONTE_API_URL in at build time so it's available as process.env.PONTE_API_URL.
      'process.env.PONTE_API_URL': JSON.stringify(process.env['PONTE_API_URL'] ?? null),
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['@ponte/shared'] })],
    resolve: { alias: sharedAlias },
  },
  renderer: {
    resolve: { alias: sharedAlias },
    plugins: [react()],
    build: {
      rollupOptions: {
        input: {
          linking: resolve(__dirname, 'src/renderer/linking.html'),
        },
      },
    },
  },
});
