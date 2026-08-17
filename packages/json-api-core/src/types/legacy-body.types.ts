/**
 * Legacy (v1) JSON:API-lite request body shape.
 *
 * Inside `data`:
 *
 * - `id`: optional string for updates.
 * - All other keys are interpreted as either attributes (scalar / structured values) or relations (scalar id for to-one,
 *   array of ids for to-many, `null` to clear a to-one). The runtime normalizer walks ORM relation metadata to decide.
 *
 * Example:
 *
 * ```jsonc
 * {
 *   "data": {
 *     "id": "uuid",
 *     "name": "John",
 *     "email": "john@example.com",
 *     "roles": ["role-1", "role-2"],
 *     "company": "company-1"
 *   }
 * }
 * ```
 */
export interface ILegacyResourceBody {
  data: ILegacyResourceBodyData;
}

export interface ILegacyResourceBodyData {
  id?: string | number;
  [field: string]: LegacyFieldValue | undefined;
}

export type LegacyFieldValue = string | number | boolean | null | Date | Array<string | number> | ILegacyNestedObject;

export interface ILegacyNestedObject {
  [key: string]: unknown;
}
