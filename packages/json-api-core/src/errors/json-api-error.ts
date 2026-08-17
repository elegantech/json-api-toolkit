import type { ILinkObject } from '../types/json-api.types.js';

export type IJsonApiErrorSource = { pointer: string } | { parameter: string } | { header: string };

export interface IJsonApiError {
  status?: string;
  code?: string;
  title?: string;
  detail?: string;
  source?: IJsonApiErrorSource;
  meta?: Record<string, unknown>;
  links?: Partial<Record<'about' | 'type', ILinkObject | string | null>>;
}

export interface IJsonApiErrorsResponse {
  errors: IJsonApiError[];
  jsonapi?: { version?: string };
  meta?: Record<string, unknown>;
}
