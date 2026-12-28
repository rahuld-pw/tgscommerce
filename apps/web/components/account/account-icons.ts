import {
  BookIcon,
  BoxIcon,
  GiftIcon,
  HeartIcon,
  HomeIcon,
  PinIcon,
  ReceiptIcon,
  SchoolIcon,
} from '@/components/icons';

/** Icons for the account menu and shortcut tiles; shared by server and client code. */
export const ACCOUNT_ICONS = {
  home: HomeIcon,
  orders: BoxIcon,
  rewards: GiftIcon,
  children: SchoolIcon,
  preorders: BookIcon,
  wishlist: HeartIcon,
  bulk: ReceiptIcon,
  addresses: PinIcon,
} as const;

export type AccountLink = { href: string; label: string; icon: keyof typeof ACCOUNT_ICONS };
