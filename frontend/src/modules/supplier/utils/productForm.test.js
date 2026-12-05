import { describe, it, expect } from 'vitest';
import { resolveProductTaxonomy, missingProductFields } from './productForm';

const base = {
  selectedProductOption: '', customProductName: '',
  selectedCategoryOption: '', customCategoryName: '',
  selectedSubCategoryOption: '', customSubCategoryName: '',
};

describe('resolveProductTaxonomy', () => {
  it('REGRESSION: custom product + existing category/sub-category resolves (used to fail)', () => {
    const r = resolveProductTaxonomy({
      ...base,
      selectedProductOption: 'Other', customProductName: 'Caustic Flakes',
      selectedCategoryOption: 'Chemicals', selectedSubCategoryOption: 'Detergents',
    });
    expect(r).toEqual({ product: 'Caustic Flakes', category: 'Chemicals', subCategory: 'Detergents' });
    expect(missingProductFields(r, 100, 'Kg')).toEqual([]);
  });

  it('custom product + custom category + custom sub-category', () => {
    const r = resolveProductTaxonomy({
      ...base,
      selectedProductOption: 'Other', customProductName: 'Widget',
      selectedCategoryOption: 'Other', customCategoryName: 'Gadgets',
      selectedSubCategoryOption: 'Other', customSubCategoryName: 'Small Gadgets',
    });
    expect(r).toEqual({ product: 'Widget', category: 'Gadgets', subCategory: 'Small Gadgets' });
  });

  it('existing product + custom category uses the custom sub-category even if the dropdown still says ""', () => {
    const r = resolveProductTaxonomy({
      ...base,
      selectedProductOption: 'Soda', selectedCategoryOption: 'Other', customCategoryName: 'New Cat',
      selectedSubCategoryOption: 'Other', customSubCategoryName: 'New Sub',
    });
    expect(r).toEqual({ product: 'Soda', category: 'New Cat', subCategory: 'New Sub' });
  });

  it('existing category + custom sub-category', () => {
    const r = resolveProductTaxonomy({
      ...base,
      selectedProductOption: 'Other', customProductName: 'X',
      selectedCategoryOption: 'Chemicals', selectedSubCategoryOption: 'Other', customSubCategoryName: 'Bleach',
    });
    expect(r).toEqual({ product: 'X', category: 'Chemicals', subCategory: 'Bleach' });
  });

  it('plain template selection', () => {
    expect(resolveProductTaxonomy({ ...base, selectedProductOption: 'Soda', selectedCategoryOption: 'Chem', selectedSubCategoryOption: 'Sub' }))
      .toEqual({ product: 'Soda', category: 'Chem', subCategory: 'Sub' });
  });

  it('trims and collapses whitespace in custom names', () => {
    const r = resolveProductTaxonomy({ ...base, selectedProductOption: 'Other', customProductName: '  Caustic   Soda  ', selectedCategoryOption: 'C', selectedSubCategoryOption: 'S' });
    expect(r.product).toBe('Caustic Soda');
  });

  it('whitespace-only custom names count as missing', () => {
    const r = resolveProductTaxonomy({ ...base, selectedProductOption: 'Other', customProductName: '   ', selectedCategoryOption: 'C', selectedSubCategoryOption: 'S' });
    expect(missingProductFields(r, 10, 'Kg')).toEqual(['Product name']);
  });
});

describe('missingProductFields', () => {
  it('names exactly what is missing', () => {
    expect(missingProductFields({ product: '', category: '', subCategory: '' }, 0, '')).toEqual(['Product name', 'Category', 'Sub category', 'Wholesale rate', 'Unit (what the rate is per)']);
    expect(missingProductFields({ product: 'a', category: 'b', subCategory: 'c' }, '0', 'Kg')).toEqual(['Wholesale rate']);
    expect(missingProductFields({ product: 'a', category: 'b', subCategory: 'c' }, '5', '  ')).toEqual(['Unit (what the rate is per)']);
    expect(missingProductFields({ product: 'a', category: 'b', subCategory: 'c' }, '5')).toEqual(['Unit (what the rate is per)']);
    expect(missingProductFields({ product: 'a', category: 'b', subCategory: 'c' }, '250', 'Box')).toEqual([]);
  });
});
