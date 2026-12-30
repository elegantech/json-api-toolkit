import type { ILinkObject } from '../types/json-api.types.js';

/**
 * @since 0.1.0
 */
export type IJsonApiErrorSource = { pointer: string } | { parameter: string } | { header: string };

/**
 * @since 0.1.0
 */
export interface IJsonApiError {
  status?: string;
  code?: string;
  title?: string;
  detail?: string;
  source?: IJsonApiErrorSource;
  meta?: Record<string, unknown>;
  links?: Partial<Record<'about' | 'type', ILinkObject | string | null>>;
}

/**
 * @since 0.1.0
 */
export interface IJsonApiErrorsResponse {
  errors: IJsonApiError[];
  jsonapi?: { version?: string };
  meta?: Record<string, unknown>;
}
