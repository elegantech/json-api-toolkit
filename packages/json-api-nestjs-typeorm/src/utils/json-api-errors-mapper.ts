import type { ValidationError } from 'class-validator';

import { type ArgumentMetadata, HttpStatus } from '@nestjs/common';

import {
  type IJsonApiError,
  type IJsonApiErrorSource,
  jsonApiPointerFromPath,
  plainJsonPointerFromPath,
} from '@elegantech/json-api-core';

export type ValidationLocation = 'body' | 'query' | 'params' | 'headers' | 'custom';

export interface IMapToJsonApiErrorsOptions {
  /**
   * Emit plain RFC 6901 JSON Pointers for body errors (`/credentials/password`) instead of JSON:API resource pointers
   * (`/data/attributes/...`). Set for raw (non-JSON:API) request bodies — see `@JsonApiRawBody()`. Defaults to
   * `false`.
   */
  rawBody?: boolean;
}

interface IFlattenedError {
  path: string;
  error: ValidationError;
}

const flattenErrors = (errors: ValidationError[], parentPath = ''): IFlattenedError[] => {
  const flattened: IFlattenedError[] = [];

  for (const error of errors) {
    const path = parentPath ? `${parentPath}.${error.property}` : error.property;

    if (error.children && error.children.length > 0) {
      flattened.push(...flattenErrors(error.children, path));
    } else {
      flattened.push({ path, error });
    }
  }

  return flattened;
};

const buildSource = (where: ValidationLocation, path: string, rawBody: boolean): IJsonApiErrorSource | undefined => {
  if (where === 'body') {
    return { pointer: rawBody ? plainJsonPointerFromPath(path) : jsonApiPointerFromPath(path) };
  }

  if (where === 'query' || where === 'params') {
    return { parameter: path };
  }

  if (where === 'headers') {
    return { header: path.toLowerCase() };
  }

  return undefined;
};

export const mapToJsonApiErrors = (
  errors: ValidationError[],
  where: ValidationLocation,
  status: HttpStatus = HttpStatus.UNPROCESSABLE_ENTITY,
  options: IMapToJsonApiErrorsOptions = {}
): IJsonApiError[] => {
  const rawBody = options.rawBody ?? false;

  const flat = flattenErrors(errors);

  const list: IJsonApiError[] = [];

  for (const { path, error } of flat) {
    const constraints = error.constraints ?? {};

    const entries = Object.entries(constraints);

    const source = buildSource(where, path, rawBody);

    if (entries.length === 0) {
      const fallback: IJsonApiError = {
        status: String(status),
        title: 'Validation failed',
        detail: `Invalid value for "${path}"`,
        meta: { value: error.value ?? undefined },
      };

      if (source) {
        fallback.source = source;
      }

      list.push(fallback);

      continue;
    }

    for (const [code, detail] of entries) {
      const item: IJsonApiError = {
        status: String(status),
        code,
        title: 'Validation failed',
        detail,
        meta: { value: error.value ?? undefined },
      };

      if (source) {
        item.source = source;
      }

      list.push(item);
    }
  }

  if (list.length === 0) {
    return [
      {
        status: String(status),
        title: 'Validation failed',
        detail: 'Request validation failed.',
      },
    ];
  }

  return list;
};

const HEADER_HINTS = new Set(['authorization', 'content-type', 'accept']);

const looksLikeHeaders = (value: unknown): boolean => {
  if (value === null || typeof value !== 'object') {
    return false;
  }

  const keys = Object.keys(value);

  if (keys.length === 0) {
    return false;
  }

  const sample = keys.slice(0, Math.min(keys.length, 6)).map((key) => key.toLowerCase());

  return sample.some((key) => HEADER_HINTS.has(key) || key.startsWith('x-'));
};

export const detectValidationLocation = (metadata: ArgumentMetadata, value: unknown): ValidationLocation => {
  switch (metadata.type) {
    case 'body': {
      return 'body';
    }

    case 'query': {
      return 'query';
    }

    case 'param': {
      return 'params';
    }

    case 'custom': {
      return looksLikeHeaders(value) ? 'headers' : 'custom';
    }

    default: {
      return 'custom';
    }
  }
};
