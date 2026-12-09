/** The three floral waters of the QATRA document. No other product category exists. */
export const PRODUCT_TYPES = ['zhar', 'ward', 'atarchia'] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];

export const WEIGHT_KINDS = ['flower_weight', 'floral_water_weight'] as const;
export type WeightKind = (typeof WEIGHT_KINDS)[number];
