/**
 * Light or dark. By default Wishbox follows the phone's own dark mode setting, live;
 * "Look" in Me & family can pin it to light or dark on this phone.
 * index.html runs the same check before the first paint so there's no white flash.
 */
export type Appearance = 'auto' | 'light' | 'dark';

const KEY = 'wishbox-appearance';
const LIGHT_BAR = '#5B3FD6';
const DARK_BAR = '#13102A';

export function getAppearance(): Appearance {
  try {
    const a = localStorage.getItem(KEY);
    return a === 'light' || a === 'dark' ? a : 'auto';
  } catch {
    return 'auto';
  }
}

const media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

export function isDark(a: Appearance = getAppearance()): boolean {
  return a === 'dark' || (a === 'auto' && !!media?.matches);
}

export function applyAppearance(a: Appearance = getAppearance()) {
  const dark = isDark(a);
  const root = document.documentElement;
  root.classList.toggle('dark', dark);
  // The phone's status bar colour: follows the phone when on auto, else matches the pinned look.
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    const forDark = m.media.includes('dark');
    m.content = a === 'auto' ? (forDark ? DARK_BAR : LIGHT_BAR) : dark ? DARK_BAR : LIGHT_BAR;
  });
}

export function setAppearance(a: Appearance) {
  try {
    if (a === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, a);
  } catch { /* private mode */ }
  applyAppearance(a);
}

export function initAppearance() {
  applyAppearance();
  media?.addEventListener?.('change', () => applyAppearance());
}
