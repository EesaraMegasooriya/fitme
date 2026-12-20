import {
  CalendarDays, Heart, LayoutDashboard, Layers, MessageSquareText, Scan, Shirt, ShoppingBag, Sparkles, UserRound, type LucideIcon,
} from 'lucide-react';

export interface NavItem { label: string; href: string; icon: LucideIcon; section: 'wardrobe' | 'plan' | 'you'; mobile?: boolean }

export const NAV: NavItem[] = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard, section: 'wardrobe', mobile: true },
  { label: 'Wardrobe', href: '/wardrobe', icon: Shirt, section: 'wardrobe', mobile: true },
  { label: 'Outfit Studio', href: '/outfit-studio', icon: Sparkles, section: 'wardrobe', mobile: true },
  { label: 'Saved Outfits', href: '/saved-outfits', icon: Layers, section: 'wardrobe', mobile: true },
  { label: 'AI Stylist', href: '/ai-stylist', icon: MessageSquareText, section: 'plan' },
  { label: 'Calendar', href: '/calendar', icon: CalendarDays, section: 'plan' },
  { label: 'Shopping', href: '/shopping', icon: ShoppingBag, section: 'plan' },
  { label: 'Wishlist', href: '/wishlist', icon: Heart, section: 'plan' },
  { label: 'Virtual Try-On', href: '/try-on', icon: Scan, section: 'you' },
  { label: 'Profile', href: '/profile', icon: UserRound, section: 'you' },
];

export const NAV_SECTIONS = [
  { id: 'wardrobe', label: 'Wardrobe' },
  { id: 'plan', label: 'Plan & discover' },
  { id: 'you', label: 'You' },
] as const;
