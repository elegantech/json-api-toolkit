const isIndexLike = (value: string): boolean => /^[0-9]+$/.test(value);

/**
 * Members JSON:API allows beside `data` at the top level of a document.
 *
 * Deliberately **not** the same list as the write-side `DOCUMENT_MEMBERS` of `@elegantech/json-api-nestjs-typeorm`:
 * this one includes `included`, because an error may name it, while a write document must never carry it. Do not
 * cross-import one for the other.
 */
const DOCUMENT_MEMBERS = new Set(['meta', 'jsonapi', 'links', 'included']);

/**
 * Members JSON:API allows on a resource object beside `attributes` / `relationships`.
 */
const RESOURCE_MEMBERS = new Set(['meta', 'links']);

/**
 * Escapes a path segment per RFC 6901 (`~` → `~0`, `/` → `~1`).
 */
const escapePointerSegment = (segment: string): string => segment.replaceAll('~', '~0').replaceAll('/', '~1');

/**
 * Converts a dotted property path produced by `class-validator` into a plain JSON Pointer string (RFC 6901) rooted at
 * the request body, with no JSON:API `data`/`attributes` envelope.
 *
 * - `refreshToken` → `/refreshToken`
 * - `credentials.password` → `/credentials/password`
 * - `items.0.name` → `/items/0/name`
 * - Empty input → empty pointer (whole document)
 *
 * Used for raw (non-JSON:API) bodies.
 *
 * @since 0.1.0
 */
export const plainJsonPointerFromPath = (dotPath: string): string => {
  const segments = dotPath.split('.').filter((segment) => segment.length > 0);

  if (segments.length === 0) {
    return '';
  }

  return `/${segments.map((segment) => escapePointerSegment(segment)).join('/')}`;
};

/**
 * Converts a dotted property path produced by `class-validator` into a JSON Pointer string (RFC 6901) compatible with
 * the JSON:API `source.pointer` field.
 *
 * - `data` → `/data`
 * - `data.id` → `/data/id`
 * - `data.attributes.email` → `/data/attributes/email`
 * - `data.relationships.company.data.id` → `/data/relationships/company/data/id`
 * - `data.relationships.tags.data.0.id` → `/data/relationships/tags/data/0/id`
 *
 * Paths that do not match a known JSON:API shape are assumed to point at `data.attributes`.
 *
 * @since 0.1.0
 */
export const jsonApiPointerFromPath = (dotPath: string): string => {
  const segments = dotPath.split('.').filter((segment) => segment.length > 0);

  if (segments.length === 0) {
    return '/data/attributes';
  }

  if (segments.length === 1 && segments[0] === 'data') {
    return '/data';
  }

  // A member of the document itself (`meta`, `jsonapi`, …) is not an attribute:
  // pointing at `/data/attributes/meta` would name something the request does
  // not contain, and the caller could not find what the error is about.
  if (segments[0] !== undefined && DOCUMENT_MEMBERS.has(segments[0])) {
    return `/${segments.map((segment) => escapePointerSegment(segment)).join('/')}`;
  }

  if (segments[0] === 'data' && segments[1] !== undefined && RESOURCE_MEMBERS.has(segments[1])) {
    return `/data/${segments
      .slice(1)
      .map((segment) => escapePointerSegment(segment))
      .join('/')}`;
  }

  if (segments[0] === 'data' && segments[1] === 'id') {
    return '/data/id';
  }

  if (segments[0] === 'data' && segments[1] === 'type') {
    return '/data/type';
  }

  if (segments[0] === 'data' && segments[1] === 'attributes') {
    if (segments.length === 2) {
      return '/data/attributes';
    }

    return `/data/attributes/${segments.slice(2).join('/')}`;
  }

  // The whole member, with nothing under it — what a resource that declares no
  // writable relationships reports when a request carries some.
  if (segments.length === 2 && segments[0] === 'data' && segments[1] === 'relationships') {
    return '/data/relationships';
  }

  if (segments[0] === 'data' && segments[1] === 'relationships' && segments[2]) {
    const relationName = segments[2];

    if (segments.length === 3) {
      return `/data/relationships/${relationName}`;
    }

    if (segments[3] !== 'data') {
      return `/data/relationships/${relationName}/${segments.slice(3).join('/')}`;
    }

    if (segments.length === 4) {
      return `/data/relationships/${relationName}/data`;
    }

    if (segments.length === 5 && segments[4] === 'id') {
      return `/data/relationships/${relationName}/data/id`;
    }

    if (segments.length === 6 && isIndexLike(segments[4]) && segments[5] === 'id') {
      return `/data/relationships/${relationName}/data/${segments[4]}/id`;
    }

    if (segments[4] === 'attributes') {
      if (segments.length === 5) {
        return `/data/relationships/${relationName}/data/attributes`;
      }

      return `/data/relationships/${relationName}/data/attributes/${segments.slice(5).join('/')}`;
    }

    if (isIndexLike(segments[4]) && segments[5] === 'attributes') {
      if (segments.length === 6) {
        return `/data/relationships/${relationName}/data/${segments[4]}/attributes`;
      }

      return `/data/relationships/${relationName}/data/${segments[4]}/attributes/${segments.slice(6).join('/')}`;
    }

    return `/data/relationships/${relationName}/${segments.slice(3).join('/')}`;
  }

  return `/data/attributes/${segments.join('/')}`;
};
