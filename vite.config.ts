import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Served from https://zoos9.github.io/wishbox/
export default defineConfig({
  base: '/wishbox/',
  plugins: [react()],
});
