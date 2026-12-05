import type { Theme } from '../theme';

/** Decorations for the festive themes. All purely decorative (hidden from screen readers). */

const BULBS: [number, number, number, string][] = [
  [20, 13, -10, '#FFC94A'], [55, 17, 8, '#FF6B57'], [95, 13, -8, '#7FE0BF'], [130, 9, 10, '#B9A8FF'],
  [175, 14, -6, '#FFC94A'], [210, 13, 8, '#FF6B57'], [255, 13, -10, '#7FE0BF'], [290, 9, 6, '#B9A8FF'],
  [335, 14, -8, '#FFC94A'], [370, 13, 10, '#FF6B57'],
];

/**
 * The string of lights in the Christmas header. Given `people`, there is one
 * bulb per person, lit once you've got them covered; unlit bulbs stay grey.
 */
export function StringLights({ people }: { people?: { name: string; lit: boolean }[] } = {}) {
  const bulbs = people && people.length
    ? people.slice(0, 14).map((p, i, all) => {
        const x = Math.round((390 * (i + 0.5)) / all.length);
        const base = BULBS[i % BULBS.length];
        return { x, y: 11 + (i % 2) * 4, r: base[2], c: p.lit ? base[3] : '#8A84A8', lit: p.lit, name: p.name };
      })
    : BULBS.map(([x, y, r, c]) => ({ x, y, r, c, lit: true, name: '' }));
  return (
    <svg className="lights" viewBox="0 0 390 34" preserveAspectRatio="none" aria-hidden="true">
      <path d="M-5 6 Q 35 26 75 8 T 155 8 T 235 8 T 315 8 T 395 8" fill="none" stroke="#0E3B2C" strokeWidth="2.5" />
      {bulbs.map((b, i) => (
        <g key={i} transform={`translate(${b.x} ${b.y}) rotate(${b.r})`} className={b.lit ? 'bulb-on' : 'bulb-off'}>
          {b.name && <title>{b.name}{b.lit ? ': covered' : ': still needs a gift'}</title>}
          <rect x="-3" y="-2" width="6" height="5" rx="1" fill="#0E3B2C" />
          {b.lit && <ellipse className="bulb-glow" cx="0" cy="9" rx="9" ry="12" fill={b.c} opacity=".25" style={{ animationDelay: `${(i % 3) * 0.6}s` }} />}
          <ellipse cx="0" cy="9" rx="5.5" ry="8" fill={b.c} opacity={b.lit ? 1 : 0.55} />
        </g>
      ))}
    </svg>
  );
}

const FLAGS: [number, number, string][] = [
  [6, 6, '#5B3FD6'], [42, 10, '#FFC94A'], [78, 13, '#FFFFFF'], [114, 15, '#0E8A6A'], [150, 16, '#5B3FD6'],
  [186, 16, '#FFC94A'], [222, 16, '#FFFFFF'], [258, 15, '#0E8A6A'], [294, 13, '#5B3FD6'], [330, 10, '#FFC94A'], [362, 6, '#FFFFFF'],
];

export function Bunting() {
  return (
    <svg className="bunting" viewBox="0 0 390 40" preserveAspectRatio="none" aria-hidden="true">
      <path d="M-4 4 Q195 26 394 4" fill="none" stroke="#1E1838" strokeWidth="2" />
      {FLAGS.map(([x, y, c], i) => (
        <path key={i} d={`M${x} ${y} L${x + 24} ${y + 1} L${x + 12} ${y + 24} Z`} fill={c} stroke="#1E1838" strokeWidth="2" strokeLinejoin="round" />
      ))}
    </svg>
  );
}

export function Balloons({ size = 70 }: { size?: number }) {
  return (
    <svg className="balloons" width={size} height={size * 110 / 84} viewBox="0 0 84 110" aria-hidden="true">
      <path d="M22 58 Q26 80 40 108 M58 54 Q54 80 40 108" fill="none" stroke="#1E1838" strokeWidth="2" />
      <ellipse cx="22" cy="30" rx="19" ry="23" fill="#5B3FD6" stroke="#1E1838" strokeWidth="2.5" />
      <ellipse cx="60" cy="27" rx="19" ry="23" fill="#FFC94A" stroke="#1E1838" strokeWidth="2.5" />
      <path d="M18 54 L22 59 L26 54 Z M56 51 L60 56 L64 51 Z" fill="#1E1838" />
      <ellipse cx="15" cy="21" rx="4" ry="7" fill="#FFFFFF" opacity=".45" />
      <ellipse cx="53" cy="18" rx="4" ry="7" fill="#FFFFFF" opacity=".55" />
    </svg>
  );
}

/** Little corner badge on a person's card on Home: which outfit their list is wearing. */
export function ThemeBadge({ theme }: { theme: Theme }) {
  if (theme === 'christmas') {
    return (
      <svg className="theme-badge" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 2 L19 12 H15 L20 19 H4 L9 12 H5 Z" fill="#1F6B4F" stroke="#1E1838" strokeWidth="1.5" strokeLinejoin="round" />
        <rect x="10" y="19" width="4" height="3" fill="#8A5A2B" />
        <circle cx="12" cy="3" r="2" fill="#FFC94A" />
      </svg>
    );
  }
  if (theme === 'birthday') {
    return (
      <svg className="theme-badge" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 21 L12 3 L19 21 Z" fill="#5B3FD6" stroke="#1E1838" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M8 14 H16" stroke="#FFC94A" strokeWidth="2.5" />
        <circle cx="12" cy="3" r="2.4" fill="#FFC94A" stroke="#1E1838" strokeWidth="1.2" />
      </svg>
    );
  }
  return null;
}
