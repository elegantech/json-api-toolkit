import { JSON_API_MEDIA_TYPE } from '../constants.js';

/**
 * True when a `Accept` / `Content-Type`-style header value contains the JSON:API media type, ignoring media-type
 * parameters and casing.
 */
export const includesJsonApiMediaType = (value: string): boolean => {
  const segments = value
    .split(',')
    .map((entry) => entry.split(';')[0].trim().toLowerCase())
    .filter((entry) => entry.length > 0);

  return new Set(segments).has(JSON_API_MEDIA_TYPE);
};
