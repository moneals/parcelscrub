/**
 * Representative NYC streetscape imagery (Unsplash) keyed deterministically by BIN.
 * Public datasets carry no building photos, so the UI labels these as representative.
 */
const PHOTOS = [
  'photo-1574362848149-11496d93a7c7',
  'photo-1545324418-cc1a3fa10c00',
  'photo-1500916434205-0c77489c6cf7',
  'photo-1490644658840-3f2e3f8c5625',
  'photo-1534270804882-6b5048b1c1fc',
] as const;

const PINNED: Record<string, (typeof PHOTOS)[number]> = {
  '3031427': 'photo-1574362848149-11496d93a7c7',
  '1060318': 'photo-1545324418-cc1a3fa10c00',
  '4009812': 'photo-1500916434205-0c77489c6cf7',
  '2008436': 'photo-1490644658840-3f2e3f8c5625',
};

export function buildingPhotoUrl(bin: string, width = 800, height = 520): string {
  const id = PINNED[bin] ?? PHOTOS[[...bin].reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % PHOTOS.length];
  return `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${width}&h=${height}&q=70`;
}

export const HERO_SKYLINE_URL =
  'https://images.unsplash.com/photo-1496442226666-8d4d0e62e6e9?auto=format&fit=crop&w=1600&h=700&q=60';
