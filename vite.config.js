import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'frontend',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    proxy: {
      '/api': 'http://127.0.0.1:4000',
      '/media': 'http://127.0.0.1:4000',
      '/legacy-static': 'http://127.0.0.1:4000',
    },
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
});
