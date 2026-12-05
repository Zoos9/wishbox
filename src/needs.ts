import type { FamilyData } from './store';
import type { Item, Occasion, Person } from './types';
import { daysUntilChristmas, itemState } from './lib';
import { daysToBirthday } from './theme';

/** Show Christmas as "coming up" from late October. */
export const XMAS_WINDOW = 60;
/** Show a birthday as "coming up" this many days ahead. */
export const BDAY_WINDOW = 45;

export interface Need { person: Person; occasion: Exclude<Occasion, 'anytime'>; days: number; open: Item[] }

export interface GiftPlan {
  others: Person[];
  /** People who still need a gift from me for their next occasion, soonest first. */
  needs: Need[];
  /** People I've got covered for everything coming up. */
  covered: Person[];
  bdayCards: { person: Person; days: number; done: boolean }[];
  xDays: number;
  xmasSoon: boolean;
  xCovered: number;
}

/** Who still needs a gift FROM ME, for what's coming up next for them. */
export function giftPlan(data: FamilyData, people: Person[], uid: string): GiftPlan {
  const live = data.items.filter((i) => !i.deleted_at);
  const itemsOf = (p: Person) => live.filter((i) => (p.kind === 'u' ? i.owner_id === p.id : i.kid_id === p.id));
  const others = people.filter((p) => !p.isMe);

  // Wishes I've claimed or am in a group gift for.
  const myIds = new Set(data.claims.filter((c) => c.user_id === uid).map((c) => c.item_id));
  for (const g of data.groups) {
    if (g.organizer_id === uid || data.groupMembers.some((m) => m.group_id === g.id && m.user_id === uid && m.status === 'in')) myIds.add(g.item_id);
  }

  const xDays = daysUntilChristmas();
  const xmasSoon = xDays <= XMAS_WINDOW;
  // A gift counts for an occasion if the wish was for that occasion, or "anytime".
  const fits = (i: Item, occ: Occasion) => i.occasion === occ || i.occasion === 'anytime';
  const coveredFor = (p: Person, occ: Occasion) => itemsOf(p).some((i) => myIds.has(i.id) && fits(i, occ));
  const openFor = (p: Person, occ: Occasion) => itemsOf(p)
    .filter((i) => !itemState(data, i, uid).full && fits(i, occ))
    // wishes picked for this occasion first, then "anytime" ones
    .sort((a, b) => Number(b.occasion === occ) - Number(a.occasion === occ) || b.sort_order - a.sort_order);

  const needs: Need[] = [];
  const covered: Person[] = [];
  const bdayCards: GiftPlan['bdayCards'] = [];
  for (const p of others) {
    const upcoming: { occasion: Need['occasion']; days: number }[] = [];
    const b = daysToBirthday(p);
    if (b != null && b <= BDAY_WINDOW) {
      upcoming.push({ occasion: 'birthday', days: b });
      bdayCards.push({ person: p, days: b, done: coveredFor(p, 'birthday') });
    }
    if (xmasSoon) upcoming.push({ occasion: 'christmas', days: xDays });
    upcoming.sort((a, z) => a.days - z.days);
    const missing = upcoming.find((u) => !coveredFor(p, u.occasion));
    if (missing) needs.push({ person: p, ...missing, open: openFor(p, missing.occasion) });
    else if (upcoming.length) covered.push(p);
  }
  needs.sort((a, z) => a.days - z.days);
  bdayCards.sort((a, z) => a.days - z.days);
  const xCovered = others.filter((p) => coveredFor(p, 'christmas')).length;
  return { others, needs, covered, bdayCards, xDays, xmasSoon, xCovered };
}
