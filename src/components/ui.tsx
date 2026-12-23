import { useCallback, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { go, initial } from '../lib';
import { useStore } from '../store';

// ---------- Boxy, the mascot ----------

export type BoxyMood = 'happy' | 'shy' | 'peek' | 'wow' | 'sleep';

export type BoxyOutfit = 'none' | 'santa' | 'party';

export function Boxy({ size = 120, mood = 'happy', bounce = false, label, outfit = 'none' }: {
  size?: number; mood?: BoxyMood; bounce?: boolean; label?: string; outfit?: BoxyOutfit;
}) {
  const dressed = outfit !== 'none';
  const eyes = (() => {
    switch (mood) {
      case 'shy':
        // paws over the eyes
        return (
          <g>
            <rect x="30" y="66" width="24" height="14" rx="7" fill="#FF8A78" stroke="#1E1838" strokeWidth="3" />
            <rect x="66" y="66" width="24" height="14" rx="7" fill="#FF8A78" stroke="#1E1838" strokeWidth="3" />
          </g>
        );
      case 'wow':
        return (
          <g>
            <circle cx="42" cy="72" r="6" fill="#1E1838" /><circle cx="44" cy="70" r="2" fill="#fff" />
            <circle cx="78" cy="72" r="6" fill="#1E1838" /><circle cx="80" cy="70" r="2" fill="#fff" />
          </g>
        );
      case 'sleep':
        return (
          <g fill="none" stroke="#1E1838" strokeWidth="3" strokeLinecap="round">
            <path d="M37 74 Q42 78 47 74" /><path d="M73 74 Q78 78 83 74" />
          </g>
        );
      case 'peek':
        return (
          <g>
            <circle cx="46" cy="72" r="4.5" fill="#1E1838" />
            <circle cx="82" cy="72" r="4.5" fill="#1E1838" />
          </g>
        );
      default:
        return (
          <g>
            <circle cx="42" cy="74" r="4.5" fill="#1E1838" />
            <circle cx="78" cy="74" r="4.5" fill="#1E1838" />
          </g>
        );
    }
  })();
  const mouth = mood === 'wow'
    ? <ellipse cx="60" cy="90" rx="5" ry="6" fill="#1E1838" />
    : mood === 'shy'
      ? <path d="M52 90 Q60 95 68 90" fill="none" stroke="#1E1838" strokeWidth="3" strokeLinecap="round" />
      : <path d="M52 87 Q60 95 68 87" fill="none" stroke="#1E1838" strokeWidth="3" strokeLinecap="round" />;
  return (
    <svg
      className={'boxy' + (bounce ? ' boxy-bounce' : '') + (mood === 'peek' ? ' boxy-peek' : '')}
      width={size} height={size} viewBox={dressed ? '-8 -14 136 134' : '0 0 120 120'}
      role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}
    >
      <g className="boxy-lid">
        {!dressed && <>
          <path d="M60 30 C44 10 30 22 44 30 Z" fill="#FFC94A" stroke="#1E1838" strokeWidth="3" strokeLinejoin="round" />
          <path d="M60 30 C76 10 90 22 76 30 Z" fill="#FFC94A" stroke="#1E1838" strokeWidth="3" strokeLinejoin="round" />
        </>}
        <rect x="16" y="30" width="88" height="22" rx="10" fill="#FF8A78" stroke="#1E1838" strokeWidth="3" />
      </g>
      <rect x="22" y="48" width="76" height="58" rx="14" fill="#FF6B57" stroke="#1E1838" strokeWidth="3" />
      <rect x="54" y="48" width="12" height="58" fill="#FFC94A" stroke="#1E1838" strokeWidth="3" />
      <rect x="54" y="30" width="12" height="22" fill="#FFC94A" stroke="#1E1838" strokeWidth="3" className="boxy-lid" />
      {eyes}
      {mouth}
      {mood !== 'shy' && <><circle cx="32" cy="84" r="4" fill="#FFB3A8" /><circle cx="88" cy="84" r="4" fill="#FFB3A8" /></>}
      {outfit === 'santa' && <><SantaHat />{size >= 90 && <Holly />}</>}
      {outfit === 'party' && <PartyHat />}
    </svg>
  );
}

function SantaHat() {
  return (
    <g className="boxy-lid">
      <path d="M24 32 C28 8 56 -2 80 4 C94 8 104 16 106 30 L96 32 Z" fill="#D93A3A" stroke="#1E1838" strokeWidth="3" strokeLinejoin="round" />
      <circle cx="106" cy="32" r="8" fill="#FFFFFF" stroke="#1E1838" strokeWidth="3" />
      <rect x="14" y="24" width="90" height="15" rx="7.5" fill="#FFFFFF" stroke="#1E1838" strokeWidth="3" />
    </g>
  );
}

function Holly() {
  return (
    <g>
      <g transform="translate(0 2)">
        <path d="M30 58 C24 52 22 62 28 66 C26 60 32 58 30 58 Z" fill="#1F7A4D" stroke="#1E1838" strokeWidth="2" />
        <path d="M30 58 C38 52 40 62 34 66 C36 60 30 58 30 58 Z" fill="#1F7A4D" stroke="#1E1838" strokeWidth="2" />
        <circle cx="30" cy="60" r="3.2" fill="#D93A3A" stroke="#1E1838" strokeWidth="1.5" />
      </g>
    </g>
  );
}

function PartyHat() {
  return (
    <g>
      <g className="boxy-lid">
        <path d="M42 32 L62 -8 L82 32 Z" fill="#5B3FD6" />
        <path d="M48 20 L76 20 M54 8 L70 8" stroke="#FFC94A" strokeWidth="5" />
        <path d="M42 32 L62 -8 L82 32 Z" fill="none" stroke="#1E1838" strokeWidth="3" strokeLinejoin="round" />
        <circle cx="62" cy="-9" r="6" fill="#FFC94A" stroke="#1E1838" strokeWidth="3" />
      </g>
      <rect x="4" y="44" width="6" height="10" rx="2" fill="#5B3FD6" transform="rotate(-20 7 49)" />
      <rect x="108" y="56" width="6" height="10" rx="2" fill="#FFC94A" transform="rotate(25 111 61)" />
      <circle cx="12" cy="18" r="3.5" fill="#0E8A6A" />
      <circle cx="106" cy="8" r="3.5" fill="#FF6B57" />
      <rect x="96" y="96" width="6" height="10" rx="2" fill="#0E8A6A" transform="rotate(40 99 101)" />
    </g>
  );
}

// ---------- icons (stroke) ----------

const paths: Record<string, ReactNode> = {
  family: <><circle cx="9" cy="8" r="3.5" /><circle cx="17" cy="9.5" r="2.5" /><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6" /><path d="M15 15.5c3 0 6 1.5 6 4.5" /></>,
  heart: <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  home: <><path d="M4 11l8-7 8 7" /><path d="M6 9.5V19a1 1 0 0 0 1 1h3.5v-5h3v5H17a1 1 0 0 0 1-1V9.5" /></>,
  ext: <><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></>,
  bag: <><path d="M5 8h14l-1.2 11.2a1 1 0 0 1-1 .8H7.2a1 1 0 0 1-1-.8z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></>,
  calendar: <><rect x="4" y="5" width="16" height="15" rx="3" /><path d="M4 10h16M9 3v4M15 3v4" /></>,
  back: <path d="M15 5l-7 7 7 7" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  eyeOff: <><path d="M3 3l18 18" /><path d="M10.6 5.1A9.8 9.8 0 0 1 12 5c5 0 9 5 10 7-.5 1-1.6 2.6-3.2 4M6.2 6.2C4 7.7 2.6 10 2 12c1 2 5 7 10 7 1.7 0 3.2-.5 4.6-1.3" /></>,
  eye: <><path d="M2 12c1-2 5-7 10-7s9 5 10 7c-1 2-5 7-10 7S3 14 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  gift: <><rect x="4" y="8" width="16" height="12" rx="2" /><path d="M3 8h18M12 8v12M12 8c-2-4-6-3-4-1M12 8c2-4 6-3 4-1" /></>,
  link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  edit: <><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></>,
  trash: <><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3" /></>,
  share: <><path d="M12 15V3M8 7l4-4 4 4" /><path d="M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7" /></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6" /><path d="M17 11v6M14 14h6" /></>,
  ribbon: <><path d="M12 8c-2-4-6-3-4-1M12 8c2-4 6-3 4-1" /><path d="M12 8v13" /><path d="M4 12h16" /></>,
  phone: <><rect x="7" y="2" width="10" height="20" rx="2" /><path d="M11 18h2" /></>,
  out: <><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" /><path d="M10 16l-4-4 4-4M6 12h10" /></>,
  sparkle: <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />,
  up: <path d="M6 15l6-6 6 6" />,
  down: <path d="M6 9l6 6 6-6" />,
  refresh: <><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8" /><path d="M4 3.5V8h4.5" /><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16" /><path d="M20 20.5V16h-4.5" /></>,
  import: <><path d="M12 3v11M8 10l4 4 4-4" /><path d="M5 15v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  text: <><path d="M5 7V5h14v2M12 5v14M9 19h6" /></>,
  camera: <><path d="M4 8h3.5L9 5.5h6L16.5 8H20a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13" r="3.5" /></>,
  mail: <><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="M4 7.5l8 6 8-6" /></>,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
};

export function Icon({ name, size = 22, stroke = 2, fill, style }: {
  name: keyof typeof paths | string; size?: number; stroke?: number; fill?: string; style?: CSSProperties;
}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ?? 'none'} stroke="currentColor"
      strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={style}>
      {paths[name]}
    </svg>
  );
}

// ---------- small pieces ----------

export function Avatar({ name, color, size = 42 }: { name: string; color: string; size?: number }) {
  return (
    <span className="avatar" style={{ width: size, height: size, background: color, fontSize: size * 0.45 }}>
      {initial(name)}
    </span>
  );
}

export function Chip({ tone, children }: { tone: 'open' | 'planned' | 'bought' | 'partial' | 'gone'; children: ReactNode }) {
  return <span className={'chip chip-' + tone}>{children}</span>;
}

// Wishes without a photo get a little picture guessed from their name.
const PICTURES: [RegExp, string][] = [
  [/\bsocks?\b/, '🧦'], [/\b(book|novel|kindle|crossword|puzzle book)s?\b/, '📚'], [/\b(mug|cup|tumbler|coffee|tea)s?\b/, '☕'],
  [/\b(game|switch|xbox|playstation|ps5|nintendo|controller)s?\b/, '🎮'], [/\b(lego|blocks?|bricks?)\b/, '🧱'],
  [/\b(headphones?|earbuds?|airpods|speaker)s?\b/, '🎧'], [/\b(plush|teddy|stuffed|unicorn|doll)s?\b/, '🧸'],
  [/\b(camera|polaroid)s?\b/, '📷'], [/\b(watch|clock)(es)?\b/, '⌚'], [/\b(shoes?|sneakers?|boots?|slippers?)\b/, '👟'],
  [/\b(shirt|sweater|hoodie|jacket|coat|pajamas?|scarf|hat|gloves?|dress)s?\b/, '🧥'], [/\b(bike|bicycle|scooter)s?\b/, '🚲'],
  [/\b(ball|football|soccer|basketball)s?\b/, '⚽'], [/\b(art|paint|crayons?|markers?|pencils?|sketch)\b/, '🎨'],
  // Plants before kitchen things, so a "plant pot" gets a plant, not a frying pan.
  [/\b(plant|planter|garden|flowers?|seeds?)s?\b/, '🪴'], [/\b(kitchen|pan|pot|oven|knife|cook|baking)s?\b/, '🍳'],
  [/\b(candle|perfume|lotion|spa|bath)s?\b/, '🕯️'], [/\b(jewel|necklace|ring|bracelet|earrings?)\w*\b/, '💍'],
  [/\b(phone|tablet|ipad|laptop|computer)s?\b/, '📱'], [/\b(music|guitar|piano|ukulele|drum)s?\b/, '🎸'],
  [/\b(class|lesson|tickets?|concert|trip|experience|day off|massage)s?\b/, '🎟️'], [/\b(chocolate|candy|sweets|snacks?|cookies?)\b/, '🍫'],
  [/\b(dog|cat|pet)s?\b/, '🐾'], [/\b(blanket|pillow|pillowcase|sheets?|bed)s?\b/, '🛏️'], [/\b(truck|car|train)s?\b/, '🚚'],
  [/\b(frame|photo|picture)s?\b/, '🖼️'], [/\b(gift card|money|cash)\b/, '💳'],
];
export function pictureFor(title: string | undefined): string | null {
  if (!title) return null;
  const t = title.toLowerCase();
  for (const [re, pic] of PICTURES) if (re.test(t)) return pic;
  return null;
}

export function Thumb({ src, tint, size = 72, title }: { src: string | null; tint: string; size?: number; title?: string }) {
  const pic = pictureFor(title);
  return (
    <div className="thumb" style={{ width: size, height: size, '--tint': tint } as CSSProperties}>
      {src
        ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
        : pic ? <span aria-hidden="true" style={{ fontSize: size * 0.5, lineHeight: 1 }}>{pic}</span>
          : <Icon name="gift" size={size * 0.42} stroke={1.8} />}
    </div>
  );
}

export function Header({ title, sub, onBack, right, bg }: {
  title: ReactNode; sub?: ReactNode; onBack?: () => void; right?: ReactNode; bg?: string;
}) {
  return (
    <header className="top top-festive" style={bg ? { background: bg } : undefined}>
      {onBack && (
        <button type="button" className="icon-btn" aria-label="Back" onClick={onBack}>
          <Icon name="back" stroke={2.4} />
        </button>
      )}
      <div className="top-text">
        <h1>{title}</h1>
        {sub && <span className="top-sub">{sub}</span>}
      </div>
      {right}
    </header>
  );
}

export function Sheet({ onClose, children, label }: { onClose: () => void; children: ReactNode; label: string }) {
  return (
    <div className="sheet-wrap" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" aria-hidden="true" />
        <button type="button" className="sheet-close" aria-label="Close" onClick={onClose}><Icon name="close" size={22} stroke={2.6} /></button>
        {children}
      </div>
    </div>
  );
}

export function Empty({ mood = 'happy', title, children }: { mood?: BoxyMood; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Boxy size={110} mood={mood} bounce />
      <h2>{title}</h2>
      {children}
    </div>
  );
}

/**
 * Bottom bar. `add` is where the big + goes: your own list by default, a kid's
 * list when you're on a kid list you manage. null swaps it for a gift button
 * that opens the Gift finder (on someone else's list, where "add" would be read
 * as "add a gift for them").
 */
export function Nav({ active, add = 'add' }: { active: 'home' | 'me' | 'shopping' | 'gifts' | ''; add?: string | null }) {
  const { data, session } = useStore();
  const uid = session?.user.id;
  // A group gift someone asked me to chip in on, still unanswered.
  const asked = !!data && data.groupMembers.some((m) => m.user_id === uid && m.status === 'invited');
  const tab = (key: typeof active, href: string, icon: string, label: string, dot = false) => (
    <a href={'#/' + href} className={'nav-tab' + (active === key ? ' on' : '')} aria-current={active === key ? 'page' : undefined}>
      <span className="nav-icon"><Icon name={icon} size={24} />{dot && <i className="nav-dot" aria-label="(new)" />}</span>{label}
    </a>
  );
  return (
    <nav className="nav" aria-label="Main">
      {tab('home', '', 'home', 'Home')}
      {tab('me', 'me', 'heart', 'My list')}
      {add
        ? <button type="button" className="nav-add" aria-label="Add a wish" onClick={() => go(add)}>
            <Icon name="plus" size={28} stroke={3} />
          </button>
        : <button type="button" className="nav-add nav-ornament" aria-label="Gift finder" onClick={() => go('finder')}>
            <Icon name="gift" size={26} stroke={2.4} />
          </button>}
      {tab('shopping', 'shopping', 'bag', 'Shopping', asked)}
      {tab('gifts', 'finder', 'gift', 'Gifts')}
    </nav>
  );
}

export function Spinner() {
  return <div className="spinner" role="status" aria-label="Loading"><Boxy size={72} mood="peek" bounce /></div>;
}

export const SWATCHES = ['#FFC94A', '#FFB3A8', '#D5F5EA', '#EDE8FF', '#FFF1C9', '#BDE3FF', '#FFD6EC', '#E3F5B8'];
const SWATCH_NAMES = ['Sunny yellow', 'Peach', 'Mint', 'Lavender', 'Cream', 'Sky blue', 'Pink', 'Lime'];

export function ColorPick({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="swatches" role="radiogroup" aria-label="Colour">
      {SWATCHES.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={value === c} aria-label={SWATCH_NAMES[SWATCHES.indexOf(c)]}
          className={'swatch' + (value === c ? ' on' : '')} style={{ background: c }} onClick={() => onChange(c)} />
      ))}
    </div>
  );
}

// ---------- birthday: month + day (year optional, for kids' ages) ----------

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Year used when only month and day are known (a leap year, so Feb 29 works). */
export const NO_YEAR = 2000;

export function BirthdayPicker({ value, onChange, withYear = false, disabled }: {
  value: string | null; onChange: (iso: string) => void; withYear?: boolean; disabled?: boolean;
}) {
  const [y, m, d] = value ? value.split('-').map(Number) : [NO_YEAR, 0, 0];
  const set = (yy: number, mm: number, dd: number) => {
    if (!mm || !dd) { onChange(''); return; }
    const max = new Date(yy, mm, 0).getDate();
    const day = Math.min(dd, max);
    onChange(`${String(yy).padStart(4, '0')}-${String(mm).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  };
  const thisYear = new Date().getFullYear();
  return (
    <div className="row">
      <select className="input grow" disabled={disabled} aria-label="Birthday month" value={m || ''}
        onChange={(e) => set(y, Number(e.target.value), d || 1)}>
        <option value="">Month</option>
        {MONTHS.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}
      </select>
      <select className="input" style={{ width: 92 }} disabled={disabled} aria-label="Birthday day" value={d || ''}
        onChange={(e) => set(y, m || 1, Number(e.target.value))}>
        <option value="">Day</option>
        {Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
      </select>
      {withYear && (
        <select className="input" style={{ width: 104 }} disabled={disabled} aria-label="Birth year (optional)" value={y === NO_YEAR ? '' : y}
          onChange={(e) => set(Number(e.target.value) || NO_YEAR, m, d)}>
          <option value="">Year</option>
          {Array.from({ length: 25 }, (_, i) => thisYear - i).map((yy) => <option key={yy} value={yy}>{yy}</option>)}
        </select>
      )}
    </div>
  );
}

// ---------- friendly "are you sure?" sheet (instead of the browser's grey box) ----------

interface ConfirmAsk { title: string; body?: string; yes: string; no?: string; danger?: boolean }

/** const [confirmEl, confirm] = useConfirm(); if (await confirm({...})) … ; render {confirmEl}. */
export function useConfirm(): [ReactNode, (ask: ConfirmAsk) => Promise<boolean>] {
  const [ask, setAsk] = useState<(ConfirmAsk & { done: (ok: boolean) => void }) | null>(null);
  const confirm = useCallback((a: ConfirmAsk) => new Promise<boolean>((resolve) => {
    setAsk({ ...a, done: (ok) => { setAsk(null); resolve(ok); } });
  }), []);
  const el = ask ? (
    <Sheet onClose={() => ask.done(false)} label={ask.title}>
      <div className="center"><Boxy size={84} mood={ask.danger ? 'shy' : 'wow'} /></div>
      <h2 className="center" style={{ fontSize: 22 }}>{ask.title}</h2>
      {ask.body && <p className="hint center">{ask.body}</p>}
      <button className={'btn btn-block ' + (ask.danger ? 'btn-danger' : 'btn-primary')} onClick={() => ask.done(true)}>{ask.yes}</button>
      <button className="btn btn-white btn-block" onClick={() => ask.done(false)}>{ask.no ?? 'Never mind'}</button>
    </Sheet>
  ) : null;
  return [el, confirm];
}
