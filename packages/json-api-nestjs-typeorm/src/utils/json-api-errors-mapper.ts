import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { ValidationError } from 'class-validator';

import { type ArgumentMetadata, HttpStatus } from '@nestjs/common';

import {
  type IJsonApiError,
  type IJsonApiErrorSource,
  jsonApiPointerFromPath,
  plainJsonPointerFromPath,
} from '@elegantech/json-api-core';

/**
 * @since 0.1.0
 */
export type ValidationLocation = 'body' | 'query' | 'params' | 'headers' | 'custom';

/**
 * @since 0.1.0
 */
export interface IMapToJsonApiErrorsOptions {
  /**
   * Emit plain RFC 6901 JSON Pointers for body errors (`/credentials/password`) instead of JSON:API resource pointers
   * (`/data/attributes/...`). Set for raw (non-JSON:API) request bodies — see `@JsonApiRawBody()`. Defaults to
   * `false`.
   */
  rawBody?: boolean;
}

/**
 * What a class-validator constraint may set, through the `context` of its decorator, on the errors it raises. A failure
 * that is not a validation failure names its own status and title: a resource object of a type the endpoint does not
 * serve is a conflict (`409`), and an id in a document that creates a resource is forbidden (`403`).
 *
 * @since 0.2.0
 */
export interface IJsonApiErrorContext {
  status?: HttpStatus;
  title?: string;
}

/**
 * @since 0.1.0
 */
export interface IMapStandardSchemaIssuesOptions extends IMapToJsonApiErrorsOptions {
  /**
   * The value that was validated. Used to echo the offending value under `meta.value`, so a schema-validated body
   * reports the same envelope shape as a class-validated one (where the value comes from `ValidationError.value`).
   */
  value?: unknown;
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

/**
 * @since 0.1.0
 */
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
      const context = error.contexts?.[code] as IJsonApiErrorContext | undefined;

      const item: IJsonApiError = {
        status: String(context?.status ?? status),
        code,
        title: context?.title ?? 'Validation failed',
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

type StandardSchemaIssuePath = ReadonlyArray<PropertyKey | StandardSchemaV1.PathSegment>;

const issuePathKey = (segment: PropertyKey | StandardSchemaV1.PathSegment): PropertyKey =>
  typeof segment === 'object' ? segment.key : segment;

/**
 * Renders a Standard Schema issue path as the dot path the pointer helpers expect. Array indices stay numeric segments
 * (`data.attributes.tags.0`), which both pointer builders already map to `/data/attributes/tags/0`.
 */
const issueDotPath = (path: StandardSchemaIssuePath | undefined): string => {
  if (!path || path.length === 0) {
    return '';
  }

  return path.map((segment) => String(issuePathKey(segment))).join('.');
};

/**
 * Walks the validated value along an issue path to recover the member the issue is about. Returns `undefined` for a
 * path that does not resolve, which is also what class-validator reports for a missing member.
 */
const resolveIssueValue = (root: unknown, path: StandardSchemaIssuePath | undefined): unknown => {
  if (!path || path.length === 0) {
    return undefined;
  }

  let current: unknown = root;

  for (const segment of path) {
    if (current === null || typeof current !== 'object') {
      return undefined;
    }

    current = (current as Record<PropertyKey, unknown>)[issuePathKey(segment)];
  }

  return current;
};

/**
 * Maps the issues of a failed Standard Schema validation (Zod, Valibot, ArkType, …) onto the same JSON:API error
 * envelope `mapToJsonApiErrors` produces for class-validator.
 *
 * Unlike a class-validator constraint, a Standard Schema issue carries no machine-readable identifier, so the emitted
 * errors have no `code`; the human-readable `message` becomes `detail`. An issue with no path describes the document as
 * a whole (a refinement over the whole body, say) and is emitted without a `source`.
 *
 * @since 0.1.0
 */
export const mapStandardSchemaIssuesToJsonApiErrors = (
  issues: readonly StandardSchemaV1.Issue[],
  where: ValidationLocation,
  status: HttpStatus = HttpStatus.UNPROCESSABLE_ENTITY,
  options: IMapStandardSchemaIssuesOptions = {}
): IJsonApiError[] => {
  const rawBody = options.rawBody ?? false;

  const list: IJsonApiError[] = [];

  for (const issue of issues) {
    const path = issueDotPath(issue.path);

    const item: IJsonApiError = {
      status: String(status),
      title: 'Validation failed',
      detail: issue.message,
      meta: { value: resolveIssueValue(options.value, issue.path) ?? undefined },
    };

    const source = path.length > 0 ? buildSource(where, path, rawBody) : undefined;

    if (source) {
      item.source = source;
    }

    list.push(item);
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

/**
 * @since 0.1.0
 */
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
