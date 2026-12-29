import { describe, expect, it } from 'vitest';

import {
  findJsonApiAcceptDefect,
  findJsonApiContentTypeDefect,
  includesJsonApiMediaType,
  parseMediaTypes,
} from './media-type.js';

const JSON_API = 'application/vnd.api+json';

const EXTENSION = 'https://example.com/ext';

describe('includesJsonApiMediaType', () => {
  it('matches the canonical media type', () => {
    expect(includesJsonApiMediaType('application/vnd.api+json')).toBe(true);
  });

  it('ignores leading and trailing whitespace', () => {
    expect(includesJsonApiMediaType('   application/vnd.api+json   ')).toBe(true);
  });

  it('matches when the media type sits in a comma list', () => {
    expect(includesJsonApiMediaType('text/html, application/vnd.api+json;q=0.9')).toBe(true);
  });

  it('rejects plain JSON', () => {
    expect(includesJsonApiMediaType('application/json')).toBe(false);
  });

  it('is case-insensitive', () => {
    expect(includesJsonApiMediaType('APPLICATION/VND.API+JSON')).toBe(true);
  });

  it('returns false for empty input', () => {
    expect(includesJsonApiMediaType('')).toBe(false);
  });
});

describe('parseMediaTypes', () => {
  it('reads each media type with its parameters, in lower case', () => {
    expect(parseMediaTypes('text/html, Application/VND.API+JSON; Version=V1;q=0.5')).toEqual([
      { type: 'text/html', parameters: {} },
      { type: JSON_API, parameters: { version: 'V1', q: '0.5' } },
    ]);
  });

  it('keeps a comma and a semicolon that are inside a quoted value', () => {
    expect(parseMediaTypes(`${JSON_API}; ext="https://a.example/x,y;z https://b.example", text/plain`)).toEqual([
      { type: JSON_API, parameters: { ext: 'https://a.example/x,y;z https://b.example' } },
      { type: 'text/plain', parameters: {} },
    ]);
  });

  it('reads an escaped quote as part of the value', () => {
    expect(parseMediaTypes(String.raw`text/plain; title="say \"hi\", twice"`)).toEqual([
      { type: 'text/plain', parameters: { title: 'say "hi", twice' } },
    ]);
  });

  it('skips what is empty', () => {
    expect(parseMediaTypes('text/plain;;, ,text/html;')).toEqual([
      { type: 'text/plain', parameters: {} },
      { type: 'text/html', parameters: {} },
    ]);

    expect(parseMediaTypes('')).toEqual([]);
  });
});

describe('findJsonApiContentTypeDefect', () => {
  it.each([JSON_API, `${JSON_API}; profile="https://example.com/profile"`, 'APPLICATION/VND.API+JSON'])(
    'finds none in %s',
    (contentType) => {
      expect(findJsonApiContentTypeDefect(contentType)).toBeUndefined();
    }
  );

  it('misses the media type in another one', () => {
    expect(findJsonApiContentTypeDefect('application/json')).toEqual({ reason: 'missing' });

    expect(findJsonApiContentTypeDefect('')).toEqual({ reason: 'missing' });
  });

  it('refuses more than one media type', () => {
    expect(findJsonApiContentTypeDefect(`text/plain, ${JSON_API}`)).toEqual({ reason: 'several' });
  });

  it('names a parameter other than ext and profile', () => {
    expect(findJsonApiContentTypeDefect(`${JSON_API}; charset=utf-8`)).toEqual({
      reason: 'parameter',
      parameter: 'charset',
    });

    // A weight means nothing here, so it is one more parameter.
    expect(findJsonApiContentTypeDefect(`${JSON_API};q=0.5`)).toEqual({ reason: 'parameter', parameter: 'q' });
  });

  it('names the extensions it is asked to apply', () => {
    expect(findJsonApiContentTypeDefect(`${JSON_API}; ext="${EXTENSION}"`)).toEqual({
      reason: 'extension',
      extension: EXTENSION,
    });
  });

  it('reads past a charset with ignoreCharset, and past nothing else', () => {
    const rules = { ignoreCharset: true };

    expect(findJsonApiContentTypeDefect(`${JSON_API}; charset=utf-8`, rules)).toBeUndefined();

    expect(findJsonApiContentTypeDefect(`${JSON_API}; charset=utf-8; version=1`, rules)).toEqual({
      reason: 'parameter',
      parameter: 'version',
    });

    expect(findJsonApiContentTypeDefect(`${JSON_API}; charset=utf-8; ext="${EXTENSION}"`, rules)).toEqual({
      reason: 'extension',
      extension: EXTENSION,
    });
  });
});

describe('findJsonApiAcceptDefect', () => {
  it('finds none when one entry can be answered, whatever the others ask for', () => {
    expect(
      findJsonApiAcceptDefect(`${JSON_API}; charset=utf-8, ${JSON_API}; ext="${EXTENSION}", ${JSON_API}`)
    ).toBeUndefined();
  });

  it('does not read the weight of an entry as a parameter of the media type', () => {
    expect(findJsonApiAcceptDefect(`text/html, ${JSON_API};q=0.5`)).toBeUndefined();
  });

  it('misses the media type when no entry names it, or the one that does is weighed zero', () => {
    expect(findJsonApiAcceptDefect('application/json, */*')).toEqual({ reason: 'missing' });

    expect(findJsonApiAcceptDefect(`${JSON_API};q=0, application/json`)).toEqual({ reason: 'missing' });
  });

  it('names the parameter when every entry has one other than ext and profile', () => {
    expect(findJsonApiAcceptDefect(`${JSON_API}; charset=utf-8, text/html`)).toEqual({
      reason: 'parameter',
      parameter: 'charset',
    });
  });

  it('names the extension when the entries it does not ignore all ask for one', () => {
    expect(findJsonApiAcceptDefect(`${JSON_API}; charset=utf-8, ${JSON_API}; ext="${EXTENSION}"`)).toEqual({
      reason: 'extension',
      extension: EXTENSION,
    });
  });

  it('reads past a charset with ignoreCharset', () => {
    expect(findJsonApiAcceptDefect(`${JSON_API}; charset=utf-8`, { ignoreCharset: true })).toBeUndefined();
  });
});
