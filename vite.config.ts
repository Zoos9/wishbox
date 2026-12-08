import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const BUILD_ID = String(Date.now());

// Every iPhone browser (Safari, Chrome, Firefox) uses the phone's own WebKit, so an
// older iOS means an older engine. Vite 8's default target is Safari 16.4, and its CSS
// minifier then rewrites `max-width: 400px` as `width <= 400px`, which iOS 15 and
// iOS 16.0-16.3 don't understand, so phone-sized layout rules were silently dropped.
// Building for iOS 15 keeps both the JS and the CSS readable by those phones.
const TARGETS = ['safari15', 'ios15', 'chrome100', 'edge100', 'firefox100'];

// Served from https://zoos9.github.io/wishbox/
export default defineConfig({
  base: '/wishbox/',
  build: { target: TARGETS, cssTarget: TARGETS },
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
