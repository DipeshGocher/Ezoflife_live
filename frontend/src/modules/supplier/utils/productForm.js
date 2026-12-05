/**
 * Resolve the Product / Category / Sub-category the supplier chose in the
 * "Add Product" form.
 *
 * Each of the three dropdowns has its own "Other" option that reveals its own
 * free-text box, so each is resolved INDEPENDENTLY. (The old code treated
 * Product = "Other" as "all custom", so a supplier who picked an existing
 * category + sub-category but a custom product name got "Please fill all
 * required fields".)
 */
export const OTHER = 'Other';

const clean = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

export const resolveProductTaxonomy = ({
  selectedProductOption,
  customProductName,
  selectedCategoryOption,
  customCategoryName,
  selectedSubCategoryOption,
  customSubCategoryName,
}) => {
  const product = selectedProductOption === OTHER ? clean(customProductName) : clean(selectedProductOption);
  const category = selectedCategoryOption === OTHER ? clean(customCategoryName) : clean(selectedCategoryOption);
  // A brand-new category has no existing sub-categories, so its sub-category is always custom.
  const subCategory = (selectedCategoryOption === OTHER || selectedSubCategoryOption === OTHER)
    ? clean(customSubCategoryName)
    : clean(selectedSubCategoryOption);
  return { product, category, subCategory };
};

/** Human-readable list of what is missing, for a specific error toast. */
export const missingProductFields = ({ product, category, subCategory }, wholesaleRate, unit) => {
  const missing = [];
  if (!product) missing.push('Product name');
  if (!category) missing.push('Category');
  if (!subCategory) missing.push('Sub category');
  if (!Number(wholesaleRate)) missing.push('Wholesale rate');
  if (!(typeof unit === 'string' && unit.trim())) missing.push('Unit (what the rate is per)');
  return missing;
};
