import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const BUILD_ID = String(Date.now());

// Served from https://zoos9.github.io/wishbox/
export default defineConfig({
  base: '/wishbox/',
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  plugins: [
    react(),
    {
      // version.json lets an open app notice a new deploy and reload itself.
      name: 'wishbox-version',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD_ID }) });
      },
    },
  ],
});
