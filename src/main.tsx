import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { StoreProvider } from './store';
import { App } from './App';
import './styles.css';
import './theme.css';
import './dark.css';
import { initAppearance } from './appearance';

// "Bigger text" (Me & family) is remembered on this phone.
try { if (localStorage.getItem('wishbox-big-text') === '1') document.documentElement.classList.add('big-text'); } catch { /* private mode */ }

// Dark mode follows the phone (or the choice in Me & family) and keeps following it live.
initAppearance();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>
      <App />
    </StoreProvider>
  </StrictMode>,
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js');
  });
}

// Pick up new versions: when the app comes back to the front (or every few
// minutes), check whether a newer build is live and reload into it.
if (import.meta.env.PROD) {
  let checking = false;
  const check = async () => {
    if (checking || document.visibilityState !== 'visible') return;
    checking = true;
    try {
      const res = await fetch(import.meta.env.BASE_URL + 'version.json', { cache: 'no-store' });
      const { build } = await res.json();
      const busy = document.querySelector('.sheet, input:focus, textarea:focus');
      if (build && build !== __BUILD_ID__ && !busy) window.location.reload();
    } catch { /* offline */ } finally { checking = false; }
  };
  document.addEventListener('visibilitychange', check);
  setInterval(check, 5 * 60 * 1000);
  setTimeout(check, 3000);
}
