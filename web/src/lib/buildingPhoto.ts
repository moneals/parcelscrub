/** Aerial thumbnail with the footprint outlined, rendered by the API (`/img/building/{bin}.jpg`). */
export function buildingPhotoUrl(bin: string): string {
  return `/img/building/${bin}.jpg`;
}

export const AERIAL_CREDIT = '2024 aerial · © City of New York';

export const HERO_SKYLINE_URL =
  'https://images.unsplash.com/photo-1496442226666-8d4d0e62e6e9?auto=format&fit=crop&w=1600&h=700&q=60';
