import { daysBetween, nextBirthday } from './lib';
import type { Occasion, Person } from './types';

/** A theme is an "outfit" for the app or a list: same layout, new colours and a dressed-up Boxy. */
export type Theme = Occasion;

/** Days before someone's birthday that their list starts wearing the party theme. */
export const BIRTHDAY_LEAD_DAYS = 30;

/** For trying a theme out on any date: localStorage 'wishbox-theme' = christmas | birthday | anytime. */
function override(): Theme | null {
  try {
    const t = localStorage.getItem('wishbox-theme');
    return t === 'christmas' || t === 'birthday' || t === 'anytime' ? t : null;
  } catch {
    return null;
  }
}

/** December 1 to 26 is Christmas. */
export function isChristmasSeason(now = new Date()): boolean {
  return now.getMonth() === 11 && now.getDate() <= 26;
}

/** The whole app's look: Christmas in December, everyday otherwise. */
export function appTheme(now = new Date()): Theme {
  const o = override();
  if (o === 'christmas' || o === 'anytime') return o;
  return isChristmasSeason(now) ? 'christmas' : 'anytime';
}

/** Days until this person's next birthday, or null when it isn't known. */
export function daysToBirthday(p: Pick<Person, 'birthday'>, now = new Date()): number | null {
  const b = nextBirthday(p.birthday, now);
  return b ? daysBetween(now, b) : null;
}

/**
 * The look of someone's list follows what's coming up for them:
 * a birthday within 30 days wins, otherwise December is Christmas, otherwise anytime.
 * Tapping the Christmas or Birthday filter on a list switches it to that theme.
 */
export function listTheme(p: Pick<Person, 'birthday'>, filter?: string, now = new Date()): Theme {
  if (filter === 'christmas' || filter === 'birthday') return filter;
  const o = override();
  if (o) return o;
  const d = daysToBirthday(p, now);
  if (d != null && d <= BIRTHDAY_LEAD_DAYS) return 'birthday';
  return isChristmasSeason(now) ? 'christmas' : 'anytime';
}
