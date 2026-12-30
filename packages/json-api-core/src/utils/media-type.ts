import { JSON_API_MEDIA_TYPE } from '../constants.js';

/**
 * True when a `Accept` / `Content-Type`-style header value contains the JSON:API media type, ignoring media-type
 * parameters and casing.
 *
 * @since 0.1.0
 */
export const includesJsonApiMediaType = (value: string): boolean => {
  const segments = value
    .split(',')
    .map((entry) => entry.split(';')[0].trim().toLowerCase())
    .filter((entry) => entry.length > 0);

  return new Set(segments).has(JSON_API_MEDIA_TYPE);
};

/**
 * One media type of an `Accept` or a `Content-Type`: its name in lower case, and its parameters by their name in lower
 * case, without the quotes of a quoted value. The `q` of an `Accept` is among them, although it weighs the entry and
 * says nothing about the media type.
 *
 * @since 0.9.0
 */
export interface IMediaTypeEntry {
  type: string;
  parameters: Record<string, string>;
}

/**
 * Splits at each `separator` that is not inside a quoted value, where it is part of the value.
 */
const splitOutsideQuotes = (value: string, separator: string): string[] => {
  const parts: string[] = [];

  let current = '';

  let quoted = false;

  for (let index = 0; index < value.length; index++) {
    const character = value[index];

    // A backslash inside quotes keeps the next character, a quote included, as it is.
    if (quoted && character === '\\') {
      current += character + (value[index + 1] ?? '');

      index++;

      continue;
    }

    if (character === '"') {
      quoted = !quoted;
    }

    if (character === separator && !quoted) {
      parts.push(current);

      current = '';

      continue;
    }

    current += character;
  }

  parts.push(current);

  return parts;
};

const unquote = (value: string): string =>
  value.length >= 2 && value.startsWith('"') && value.endsWith('"')
    ? value.slice(1, -1).replaceAll(/\\(.)/gu, '$1')
    : value;

/**
 * Reads the media types of an `Accept` or a `Content-Type`, in the order they are written. Unlike
 * {@link includesJsonApiMediaType} it keeps the parameters, and a comma or a semicolon inside a quoted value, such as
 * the URIs of `ext`, does not end the entry.
 *
 * @since 0.9.0
 */
export const parseMediaTypes = (value: string): IMediaTypeEntry[] =>
  splitOutsideQuotes(value, ',').flatMap((entry) => {
    const [name = '', ...rest] = splitOutsideQuotes(entry, ';');

    const type = name.trim().toLowerCase();

    if (type === '') {
      return [];
    }

    const parameters: Record<string, string> = {};

    for (const parameter of rest) {
      const equals = parameter.indexOf('=');

      const key = (equals === -1 ? parameter : parameter.slice(0, equals)).trim().toLowerCase();

      if (key !== '') {
        parameters[key] = equals === -1 ? '' : unquote(parameter.slice(equals + 1).trim());
      }
    }

    return [{ type, parameters }];
  });

/**
 * What an application relaxes when it reads the JSON:API media type of a request.
 *
 * @since 0.9.0
 */
export interface IJsonApiMediaTypeRules {
  /**
   * Reads the media type as if it had no `charset`, the parameter some HTTP clients add to a JSON body on their own.
   */
  ignoreCharset?: boolean;
}

/**
 * Why a `Content-Type` or an `Accept` cannot be taken as the JSON:API media type:
 *
 * - `missing`: it does not name the media type, or an `Accept` rules it out with `q=0`.
 * - `several`: a `Content-Type` names more than one media type.
 * - `parameter`: the media type has a parameter other than `ext` and `profile`, which is the one named.
 * - `extension`: it asks for the extensions named, and none is supported.
 *
 * @since 0.9.0
 */
export type JsonApiMediaTypeDefect =
  | { reason: 'missing' }
  | { reason: 'several' }
  | { reason: 'parameter'; parameter: string }
  | { reason: 'extension'; extension: string };

const findParametersDefect = (
  parameters: Record<string, string>,
  { ignoreCharset = false }: IJsonApiMediaTypeRules
): JsonApiMediaTypeDefect | undefined => {
  const parameter = Object.keys(parameters).find(
    (name) => name !== 'ext' && name !== 'profile' && !(ignoreCharset && name === 'charset')
  );

  if (parameter !== undefined) {
    return { reason: 'parameter', parameter };
  }

  // An unknown profile is ignored, and an extension has to be applied: none is, so every one is unsupported.
  const extension = parameters['ext']?.trim() ?? '';

  return extension === '' ? undefined : { reason: 'extension', extension };
};

/**
 * Why the `Content-Type` of a request is not the JSON:API media type as a server has to receive it, or `undefined` when
 * it is: alone, and with no parameter other than `profile`.
 *
 * @since 0.9.0
 *
 * @see {@link https://jsonapi.org/format/1.1/#content-negotiation-servers}
 */
export const findJsonApiContentTypeDefect = (
  contentType: string,
  rules: IJsonApiMediaTypeRules = {}
): JsonApiMediaTypeDefect | undefined => {
  const entries = parseMediaTypes(contentType);

  if (!entries.some(({ type }) => type === JSON_API_MEDIA_TYPE)) {
    return { reason: 'missing' };
  }

  if (entries.length > 1) {
    return { reason: 'several' };
  }

  return findParametersDefect(entries[0].parameters, rules);
};

/**
 * Why an `Accept` leaves a server no way to answer with JSON:API, or `undefined` when one of its entries can be
 * answered. An entry with a parameter other than `ext` and `profile` is ignored, and so is one weighed `q=0`; among the
 * others, one that asks for an extension cannot be answered.
 *
 * When no entry can be answered, the reason is the extension if some entry was left to ask for one, and the parameter
 * otherwise.
 *
 * @since 0.9.0
 *
 * @see {@link https://jsonapi.org/format/1.1/#content-negotiation-servers}
 */
export const findJsonApiAcceptDefect = (
  accept: string,
  rules: IJsonApiMediaTypeRules = {}
): JsonApiMediaTypeDefect | undefined => {
  const defects: JsonApiMediaTypeDefect[] = [];

  for (const { type, parameters } of parseMediaTypes(accept)) {
    const { q, ...mediaTypeParameters } = parameters;

    if (type !== JSON_API_MEDIA_TYPE || (q !== undefined && Number(q) === 0)) {
      continue;
    }

    const defect = findParametersDefect(mediaTypeParameters, rules);

    if (defect === undefined) {
      return undefined;
    }

    defects.push(defect);
  }

  return defects.find(({ reason }) => reason === 'extension') ?? defects[0] ?? { reason: 'missing' };
};
