// Implant size numbering.
// The catalog is Orthovasive's SIGNATURE uncemented stem: 9 real sizes, numbered 0 to 8 by the company.
// Internally (database, kits, tracking) sizes keep ids 1..9 so that 0 is never used as an id.
// Always show sizes to people with these helpers, never the raw id.
export const SIZE_COUNT = 9;
export const SIZE_IDS = Array.from({ length: SIZE_COUNT }, (_, i) => i + 1);
/** Company size number for an internal id, e.g. 5 -> "4". */
export const sizeNo = (id: number): string => String(id - 1);
/** Display name, e.g. 5 -> "Size 4". */
export const sizeName = (id: number): string => `Size ${id - 1}`;
