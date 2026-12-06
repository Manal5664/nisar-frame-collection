export const PRODUCT_TYPES = ['FRAME', 'MIRROR', 'CLOCK', 'DECOR'];

const TYPE_ALIASES = new Map([
  ['FRAME', 'FRAME'], ['FRAMES', 'FRAME'], ['WALL_FRAME', 'FRAME'], ['WALL_FRAMES', 'FRAME'],
  ['PICTURE_FRAME', 'FRAME'], ['PICTURE_FRAMES', 'FRAME'], ['PHOTO_FRAME', 'FRAME'], ['PHOTO_FRAMES', 'FRAME'],
  ['GALLERY_FRAME', 'FRAME'], ['GALLERY_FRAMES', 'FRAME'],
  ['MIRROR', 'MIRROR'], ['MIRRORS', 'MIRROR'], ['WALL_MIRROR', 'MIRROR'], ['WALL_MIRRORS', 'MIRROR'],
  ['CLOCK', 'CLOCK'], ['CLOCKS', 'CLOCK'], ['WALL_CLOCK', 'CLOCK'], ['WALL_CLOCKS', 'CLOCK'],
  ['DECOR', 'DECOR'], ['DECORATION', 'DECOR'], ['DECORATIONS', 'DECOR'], ['HOME_DECOR', 'DECOR'], ['HOME_DECORATION', 'DECOR'],
]);

export function normalizeProductType(value) {
  if (value === null || value === undefined || String(value).trim() === '') return undefined;
  const key = String(value).trim().toUpperCase().replace(/[\s-]+/g, '_');
  return TYPE_ALIASES.get(key);
}

export function inferProductTypeFromCategory(category) {
  const label = `${category?.slug || ''} ${category?.name || ''}`.toLowerCase().replace(/[_-]+/g, ' ');
  if (/\bmirror(s)?\b/.test(label)) return 'MIRROR';
  if (/\bclock(s)?\b/.test(label)) return 'CLOCK';
  if (/\b(frame|frames|gallery|photo frame|picture frame)\b/.test(label)) return 'FRAME';
  if (/\b(decor|decoration|home)\b/.test(label)) return 'DECOR';
  return undefined;
}

export function resolveProductType(value, category) {
  const explicit = normalizeProductType(value);
  const mapped = inferProductTypeFromCategory(category);
  if (explicit && mapped && explicit !== mapped) {
    return { productType: undefined, mappedProductType: mapped, conflict: true };
  }
  return { productType: explicit || mapped, mappedProductType: mapped, conflict: false };
}
