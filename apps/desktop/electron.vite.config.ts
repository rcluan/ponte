import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['@ponte/shared'] })],
    resolve: {
      alias: {
        '@ponte/shared': resolve(__dirname, '../../packages/shared/src/index.ts'),
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['@ponte/shared'] })],
    resolve: {
      alias: {
        '@ponte/shared': resolve(__dirname, '../../packages/shared/src/index.ts'),
      },
    },
  },
  renderer: {
    resolve: {
      alias: {
        '@ponte/shared': resolve(__dirname, '../../packages/shared/src/index.ts'),
      },
    },
    plugins: [react()],
  },
});
