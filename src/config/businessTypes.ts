/**
 * Business types supported at registration. The id list is mirrored by the
 * `shops_business_type_valid` CHECK constraint in the database – keep in sync.
 *
 * Each type tunes terminology and presets only; the underlying data model is
 * identical for every retail business.
 */
export interface BusinessTypeDefinition {
  id: string;
  label: string;
  /** What the "variant" dimension is called for this trade (size, pack, model…). */
  variantLabel: string;
  variantPlaceholder: string;
  /** Example product / category names used in placeholders. */
  productExample: string;
  categoryExamples: string;
  brandExample: string;
  /** Recommended quick-add variant chips (Categories & Variants page). */
  variantPresets: string[];
}

export const BUSINESS_TYPES = [
  {
    id: 'general_store',
    label: 'General / Departmental Store',
    variantLabel: 'Variant',
    variantPlaceholder: 'e.g. 500 g, Large, Blue',
    productExample: 'e.g. Steel Water Bottle',
    categoryExamples: 'Household, Personal Care, Snacks',
    brandExample: 'e.g. Milton, Local Supplier',
    variantPresets: ['Small', 'Medium', 'Large', '250 g', '500 g', '1 kg'],
  },
  {
    id: 'grocery_kirana',
    label: 'Grocery / Kirana',
    variantLabel: 'Pack size',
    variantPlaceholder: 'e.g. 1 kg, 500 ml',
    productExample: 'e.g. Basmati Rice',
    categoryExamples: 'Staples, Dairy, Beverages, Snacks',
    brandExample: 'e.g. Tata, Aashirvaad',
    variantPresets: ['100 g', '250 g', '500 g', '1 kg', '5 kg', '200 ml', '500 ml', '1 L'],
  },
  {
    id: 'apparel_fashion',
    label: 'Apparel & Fashion',
    variantLabel: 'Size',
    variantPlaceholder: 'e.g. M, 32, Free Size',
    productExample: 'e.g. Cotton Formal Shirt',
    categoryExamples: 'Shirts, Sarees, Kurtas, Kidswear',
    brandExample: 'e.g. Raymond, Local Manufacturer',
    variantPresets: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'Free Size'],
  },
  {
    id: 'footwear',
    label: 'Footwear',
    variantLabel: 'Size',
    variantPlaceholder: 'e.g. UK 8',
    productExample: 'e.g. Running Shoes',
    categoryExamples: 'Sports, Formal, Sandals, Kids',
    brandExample: 'e.g. Bata, Campus',
    variantPresets: ['UK 5', 'UK 6', 'UK 7', 'UK 8', 'UK 9', 'UK 10', 'UK 11'],
  },
  {
    id: 'electronics_mobile',
    label: 'Electronics & Mobiles',
    variantLabel: 'Model / Variant',
    variantPlaceholder: 'e.g. 8 GB / 128 GB, 1.5 Ton',
    productExample: 'e.g. Bluetooth Earbuds',
    categoryExamples: 'Mobiles, Accessories, Appliances',
    brandExample: 'e.g. Samsung, boAt',
    variantPresets: ['4/64 GB', '6/128 GB', '8/128 GB', '8/256 GB', 'Black', 'White'],
  },
  {
    id: 'pharmacy_medical',
    label: 'Pharmacy / Medical Store',
    variantLabel: 'Strength / Pack',
    variantPlaceholder: 'e.g. 500 mg × 10, 100 ml',
    productExample: 'e.g. Paracetamol Tablets',
    categoryExamples: 'Tablets, Syrups, Surgical, OTC',
    brandExample: 'e.g. Cipla, Sun Pharma',
    variantPresets: ['Strip of 10', 'Strip of 15', '100 ml', '200 ml', '250 mg', '500 mg'],
  },
  {
    id: 'cosmetics_beauty',
    label: 'Cosmetics & Beauty',
    variantLabel: 'Shade / Size',
    variantPlaceholder: 'e.g. 50 ml, Shade 02',
    productExample: 'e.g. Matte Lipstick',
    categoryExamples: 'Skin Care, Hair Care, Makeup',
    brandExample: 'e.g. Lakmé, Himalaya',
    variantPresets: ['30 ml', '50 ml', '100 ml', '200 ml', 'Shade 01', 'Shade 02'],
  },
  {
    id: 'hardware_sanitary',
    label: 'Hardware, Paints & Sanitary',
    variantLabel: 'Size / Spec',
    variantPlaceholder: 'e.g. 1/2 inch, 4 L, 9 W',
    productExample: 'e.g. PVC Pipe',
    categoryExamples: 'Plumbing, Electricals, Paints, Tools',
    brandExample: 'e.g. Asian Paints, Havells',
    variantPresets: ['1/2 inch', '3/4 inch', '1 inch', '1 L', '4 L', '9 W', '12 W'],
  },
  {
    id: 'stationery_books',
    label: 'Stationery & Books',
    variantLabel: 'Variant',
    variantPlaceholder: 'e.g. A4, 200 pages',
    productExample: 'e.g. Ruled Notebook',
    categoryExamples: 'Notebooks, Pens, Art Supplies, Books',
    brandExample: 'e.g. Classmate, Camlin',
    variantPresets: ['A4', 'A5', '100 pages', '200 pages', 'Pack of 5', 'Pack of 10'],
  },
  {
    id: 'furniture_home',
    label: 'Furniture & Home Décor',
    variantLabel: 'Size / Finish',
    variantPlaceholder: 'e.g. Queen, Walnut',
    productExample: 'e.g. Study Table',
    categoryExamples: 'Furniture, Furnishing, Décor, Kitchen',
    brandExample: 'e.g. Nilkamal, Local Carpenter',
    variantPresets: ['Single', 'Double', 'Queen', 'King', 'Walnut', 'Teak'],
  },
  {
    id: 'jewellery_accessories',
    label: 'Jewellery & Accessories',
    variantLabel: 'Size / Weight',
    variantPlaceholder: 'e.g. Ring 14, 10 g',
    productExample: 'e.g. Silver Anklet',
    categoryExamples: 'Rings, Chains, Bangles, Watches',
    brandExample: 'e.g. Local Karigar, Titan',
    variantPresets: ['Free Size', '2.4', '2.6', '2.8', '5 g', '10 g'],
  },
  {
    id: 'sports_toys',
    label: 'Sports, Toys & Gifts',
    variantLabel: 'Size / Age group',
    variantPlaceholder: 'e.g. Size 5, 3+ years',
    productExample: 'e.g. Football',
    categoryExamples: 'Sports, Toys, Gifts, Party',
    brandExample: 'e.g. Nivia, Funskool',
    variantPresets: ['Size 3', 'Size 4', 'Size 5', '3+ yrs', '5+ yrs', '8+ yrs'],
  },
  {
    id: 'auto_parts',
    label: 'Auto Parts & Accessories',
    variantLabel: 'Fitment / Spec',
    variantPlaceholder: 'e.g. Splendor, 1 L',
    productExample: 'e.g. Engine Oil',
    categoryExamples: 'Lubricants, Spares, Tyres, Accessories',
    brandExample: 'e.g. Castrol, Bosch',
    variantPresets: ['500 ml', '900 ml', '1 L', 'Front', 'Rear'],
  },
  {
    id: 'bakery_sweets',
    label: 'Bakery, Sweets & Food',
    variantLabel: 'Weight / Pack',
    variantPlaceholder: 'e.g. 250 g, 1 kg box',
    productExample: 'e.g. Kaju Katli',
    categoryExamples: 'Sweets, Namkeen, Cakes, Breads',
    brandExample: 'e.g. Haldiram’s, In-house',
    variantPresets: ['250 g', '500 g', '1 kg', 'Pack of 6', 'Pack of 12'],
  },
  {
    id: 'other',
    label: 'Other Retail',
    variantLabel: 'Variant',
    variantPlaceholder: 'e.g. Size, colour or pack',
    productExample: 'e.g. Product name',
    categoryExamples: 'Your own groupings',
    brandExample: 'e.g. Brand or supplier name',
    variantPresets: ['Small', 'Medium', 'Large'],
  },
] as const satisfies readonly BusinessTypeDefinition[];

export type BusinessTypeId = (typeof BUSINESS_TYPES)[number]['id'];

export const BUSINESS_TYPE_IDS = BUSINESS_TYPES.map((t) => t.id) as [BusinessTypeId, ...BusinessTypeId[]];

export const DEFAULT_BUSINESS_TYPE: BusinessTypeId = 'general_store';

export function isBusinessTypeId(value: unknown): value is BusinessTypeId {
  return typeof value === 'string' && (BUSINESS_TYPE_IDS as string[]).includes(value);
}

/** Returns the definition for an id, falling back to General Store for unknown/legacy values. */
export function getBusinessType(id: string | null | undefined): BusinessTypeDefinition {
  return BUSINESS_TYPES.find((t) => t.id === id) ?? BUSINESS_TYPES[0];
}
