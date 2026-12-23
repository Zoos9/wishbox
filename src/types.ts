export type Occasion = 'christmas' | 'birthday' | 'anytime';

export interface Profile {
  id: string;
  display_name: string;
  username: string | null;
  color: string;
  birthday: string | null;
}

export interface Family {
  id: string;
  name: string;
  created_by: string;
}

export interface Member {
  family_id: string;
  user_id: string;
  role: 'admin' | 'member';
}

export interface Kid {
  id: string;
  family_id: string;
  name: string;
  birthday: string | null;
  color: string;
  linked_user_id: string | null;
}

export interface KidManager {
  kid_id: string;
  user_id: string;
}

export interface Item {
  id: string;
  family_id: string;
  owner_id: string | null;
  kid_id: string | null;
  title: string;
  url: string | null;
  image_url: string | null;
  store: string | null;
  price: number | null;
  quantity: number;
  hearts: number;
  occasion: Occasion;
  note: string | null;
  sort_order: number;
  deleted_at: string | null;
  created_by: string;
  created_at: string;
}

/** An Amazon wish list a Wishbox list was imported from, for "Add new items from Amazon". */
export interface LinkedList {
  id: string;
  family_id: string;
  owner_id: string | null;
  kid_id: string | null;
  url: string;
  name: string | null;
  occasion: Occasion;
  last_checked_at: string;
}

export interface Claim {
  id: string;
  item_id: string;
  user_id: string;
  status: 'planned' | 'bought';
  quantity: number;
  created_at: string;
  updated_at: string;
}

/** A gift for someone that isn't on their wish list ("I got Mia a scarf"). Hidden from Mia. */
export interface OffListGift {
  id: string;
  family_id: string;
  giver_id: string;
  owner_id: string | null;
  kid_id: string | null;
  title: string;
  note: string | null;
  occasion: Occasion;
  status: 'planned' | 'bought';
  created_at: string;
}

/** A present someone was given, for the thank-you list: mine (only I see it) or a kid's (their managers see it). */
export interface ReceivedGift {
  id: string;
  family_id: string;
  owner_id: string | null;
  kid_id: string | null;
  from_name: string | null;
  title: string | null;
  photo_path: string | null;
  note: string | null;
  received_on: string;
  thanked_at: string | null;
  created_by: string | null;
  created_at: string;
}

export interface GiftGroup {
  id: string;
  item_id: string;
  organizer_id: string;
  target_amount: number | null;
  note: string | null;
  status: 'open' | 'bought';
}

export interface GroupMember {
  group_id: string;
  user_id: string;
  amount: number | null;
  status: 'invited' | 'in' | 'out';
}

/** Whose list: an adult ("u") or a kid ("k"). */
export interface Person {
  key: string;
  kind: 'u' | 'k';
  id: string;
  name: string;
  color: string;
  birthday: string | null;
  isMe: boolean;
  /** I manage this kid's list. */
  managed: boolean;
  /** Claims on this list are hidden from me (it's mine, or I'm the kid). */
  shielded: boolean;
}
