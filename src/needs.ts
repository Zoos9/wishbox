import type { FamilyData } from './store';
import type { Item, Occasion, OffListGift, Person } from './types';
import { daysUntilChristmas, itemState } from './lib';
import { daysToBirthday } from './theme';

/** Show Christmas as "coming up" from late October. */
export const XMAS_WINDOW = 60;
/** Show a birthday as "coming up" this many days ahead. */
export const BDAY_WINDOW = 45;

export type Event = Exclude<Occasion, 'anytime'>;

export interface Need { person: Person; occasion: Event; days: number; open: Item[] }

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
  /** People with no Christmas gift from me yet (for the countdown card). */
  xNeed: Person[];
  /** Which occasion each of my gifts counts for (item id → occasion). */
  giftFor: Map<string, Event>;
}

export const OCCASION_LABEL: Record<Occasion, string> = { christmas: 'Christmas', birthday: 'Birthday', anytime: 'Anytime' };

export function itemsOf(data: FamilyData, p: Pick<Person, 'kind' | 'id'>): Item[] {
  return data.items.filter((i) => !i.deleted_at && (p.kind === 'u' ? i.owner_id === p.id : i.kid_id === p.id));
}

/** Gifts for this person that aren't on their list (from anyone I can see). */
export function offListOf(data: FamilyData, p: Pick<Person, 'kind' | 'id'>): OffListGift[] {
  return data.offList.filter((g) => (p.kind === 'u' ? g.owner_id === p.id : g.kid_id === p.id));
}

/**
 * Is it present-opening season for my kids? From just before Christmas through
 * January, and around each kid's birthday. That's when Home offers the thank-you list.
 */
export function thanksSeason(people: Person[], now = new Date()): boolean {
  const kids = people.filter((p) => p.kind === 'k' && p.managed);
  if (!kids.length) return false;
  if ((now.getMonth() === 11 && now.getDate() >= 20) || now.getMonth() === 0) return true;
  return kids.some((k) => { const d = daysToBirthday(k); return d != null && (d <= 1 || d >= 365 - 21); });
}

/** Birthday and Christmas for a person, soonest first (birthday only when known). */
function eventsFor(p: Person): { occasion: Event; days: number }[] {
  const out: { occasion: Event; days: number }[] = [{ occasion: 'christmas', days: daysUntilChristmas() }];
  const b = daysToBirthday(p);
  if (b != null) out.push({ occasion: 'birthday', days: b });
  return out.sort((a, z) => a.days - z.days);
}

/**
 * The occasion a new wish for this person most likely belongs to:
 * their birthday if it's within 45 days, else Christmas once it's within 60 days, else anytime.
 */
export function nextOccasion(p: Pick<Person, 'birthday'> | undefined): Occasion {
  const b = p ? daysToBirthday(p) : null;
  if (b != null && b <= BDAY_WINDOW) return 'birthday';
  if (daysUntilChristmas() <= XMAS_WINDOW) return 'christmas';
  return 'anytime';
}

/** Item ids I've claimed or am in a group gift for. */
export function myGiftIds(data: FamilyData, uid: string): Set<string> {
  const ids = new Set(data.claims.filter((c) => c.user_id === uid).map((c) => c.item_id));
  for (const g of data.groups) {
    if (g.organizer_id === uid || data.groupMembers.some((m) => m.group_id === g.id && m.user_id === uid && m.status === 'in')) ids.add(g.item_id);
  }
  return ids;
}

/**
 * Which occasion each of my gifts for this person counts for (wish ids and
 * off-list gift ids alike). A gift picked for Christmas or a birthday counts
 * for that. An "anytime" gift counts for ONE occasion: the soonest one not
 * already covered, so one gift never quietly covers both a birthday and Christmas.
 */
export function assignGifts(data: FamilyData, p: Person, mine: Set<string>, uid?: string): Map<string, Event> {
  const out = new Map<string, Event>();
  const gifts: { id: string; occasion: Occasion; created_at: string }[] = [
    ...itemsOf(data, p).filter((i) => mine.has(i.id)),
    ...(uid ? offListOf(data, p).filter((g) => g.giver_id === uid) : []),
  ];
  const covered = new Set<Event>();
  for (const i of gifts) if (i.occasion !== 'anytime') { out.set(i.id, i.occasion); covered.add(i.occasion); }
  const events = eventsFor(p);
  for (const i of gifts.filter((g) => g.occasion === 'anytime').sort((a, z) => a.created_at.localeCompare(z.created_at))) {
    const e = events.find((x) => !covered.has(x.occasion)) ?? events[0];
    out.set(i.id, e.occasion);
    covered.add(e.occasion);
  }
  return out;
}

/** Who still needs a gift FROM ME, for what's coming up next for them. */
export function giftPlan(data: FamilyData, people: Person[], uid: string): GiftPlan {
  const others = people.filter((p) => !p.isMe);
  const mine = myGiftIds(data, uid);
  const giftFor = new Map<string, Event>();

  const xDays = daysUntilChristmas();
  const xmasSoon = xDays <= XMAS_WINDOW;
  // A wish fits an occasion if it was picked for it, or "anytime".
  const fits = (i: Item, occ: Occasion) => i.occasion === occ || i.occasion === 'anytime';
  const openFor = (p: Person, occ: Occasion) => itemsOf(data, p)
    .filter((i) => !itemState(data, i, uid).full && fits(i, occ))
    // wishes picked for this occasion first, then "anytime" ones
    .sort((a, b) => Number(b.occasion === occ) - Number(a.occasion === occ) || b.sort_order - a.sort_order);

  const needs: Need[] = [];
  const covered: Person[] = [];
  const bdayCards: GiftPlan['bdayCards'] = [];
  let xCovered = 0;
  const xNeed: Person[] = [];
  for (const p of others) {
    const gifts = assignGifts(data, p, mine, uid);
    gifts.forEach((v, k) => giftFor.set(k, v));
    const has = new Set(gifts.values());
    if (has.has('christmas')) xCovered++;
    else xNeed.push(p);
    const upcoming: { occasion: Event; days: number }[] = [];
    const b = daysToBirthday(p);
    if (b != null && b <= BDAY_WINDOW) {
      upcoming.push({ occasion: 'birthday', days: b });
      bdayCards.push({ person: p, days: b, done: has.has('birthday') });
    }
    if (xmasSoon) upcoming.push({ occasion: 'christmas', days: xDays });
    upcoming.sort((a, z) => a.days - z.days);
    const missing = upcoming.find((u) => !has.has(u.occasion));
    if (missing) needs.push({ person: p, ...missing, open: openFor(p, missing.occasion) });
    else if (upcoming.length) covered.push(p);
  }
  needs.sort((a, z) => a.days - z.days);
  bdayCards.sort((a, z) => a.days - z.days);
  return { others, needs, covered, bdayCards, xDays, xmasSoon, xCovered, xNeed, giftFor };
}

/** "for Mia's birthday" / "for Christmas": what a gift I'm claiming counts toward (call it before the claim). */
export function giftForLabel(data: FamilyData, people: Person[], uid: string, item: Item): string {
  const p = people.find((x) => (item.owner_id ? x.kind === 'u' && x.id === item.owner_id : x.kind === 'k' && x.id === item.kid_id));
  if (!p) return '';
  const mine = myGiftIds(data, uid);
  mine.add(item.id);
  const occ = assignGifts(data, p, mine, uid).get(item.id);
  if (!occ) return '';
  return occ === 'birthday' ? `for ${p.name.endsWith('s') ? p.name + "'" : p.name + "'s"} birthday` : 'for Christmas';
}
