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
          main: resolve(__dirname, 'src/renderer/index.html'),
          qrcode: resolve(__dirname, 'src/renderer/qrcode.html'),
          pairing: resolve(__dirname, 'src/renderer/pairing.html'),
        },
      },
    },
  },
});
