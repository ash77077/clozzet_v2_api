import {
  generateSlug,
  generateSku,
  computeAvailability,
  resolveLocalized,
} from './shop-products.helpers';

describe('generateSlug', () => {
  it('transliterates Armenian', () => {
    expect(generateSlug('Վերնաշապիկ')).toBe('vernashapik');
  });

  it('transliterates Russian', () => {
    expect(generateSlug('Футболки')).toBe('futbolki');
  });

  it('lowercases and hyphenates', () => {
    expect(generateSlug('Hello World')).toBe('hello-world');
  });

  it('strips leading/trailing hyphens', () => {
    expect(generateSlug('  test  ')).not.toMatch(/^-|-$/);
  });
});

describe('generateSku', () => {
  it('formats correctly', () => {
    expect(generateSku('tshirts', 'basic-tee', 'white', 'M')).toBe('TSH-BASI-WHI-M');
  });

  it('pads short segments', () => {
    expect(generateSku('po', 'ab', 'bl', 'XL')).toBe('POX-ABXX-BLX-XL');
  });
});

describe('computeAvailability', () => {
  it('returns in_stock when stock > 0', () => {
    expect(computeAvailability(5, 'sold_out')).toBe('in_stock');
  });

  it('returns whenOutOfStock when stock = 0', () => {
    expect(computeAvailability(0, 'made_to_order')).toBe('made_to_order');
  });

  it('returns sold_out when stock = 0 and whenOutOfStock is sold_out', () => {
    expect(computeAvailability(0, 'sold_out')).toBe('sold_out');
  });
});

describe('resolveLocalized', () => {
  it('returns lang value when present', () => {
    expect(resolveLocalized({ hy: 'Hy', en: 'En' }, 'en')).toBe('En');
  });

  it('falls back to hy when lang missing', () => {
    expect(resolveLocalized({ hy: 'Hy' }, 'ru')).toBe('Hy');
  });

  it('handles undefined gracefully', () => {
    expect(resolveLocalized(undefined, 'en')).toBeUndefined();
  });
});
