import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const webDir = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(webDir, '..');

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': path.resolve(webDir, '../shared'),
    },
  },
  server: {
    host: true,
    allowedHosts: true,
    strictPort: false,
    proxy: {
      '/api': 'http://localhost:7071',
      '/img/building': { target: 'http://localhost:7071', rewrite: (p) => `/api${p}` },
    },
    fs: {
      allow: [workspaceRoot],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          fluent: ['@fluentui/react-components'],
        },
      },
    },
  },
});
