import { describe, expect, it } from 'vitest';

import { formatErrorChain } from './error-chain.js';

describe('formatErrorChain', () => {
  it('returns the stack of an error without a cause', () => {
    const error = new Error('boom');

    expect(formatErrorChain(error)).toBe(error.stack);
  });

  it('appends one "caused by" block per link of the cause chain', () => {
    const root = new TypeError('root');

    const middle = new Error('middle', { cause: root });

    const top = new Error('top', { cause: middle });

    const rendered = formatErrorChain(top);

    expect(rendered).toBe(`${top.stack}\ncaused by: ${middle.stack}\ncaused by: ${root.stack}`);
  });

  it('describes a non-Error cause with String()', () => {
    const rendered = formatErrorChain(new Error('top', { cause: 'plain text' }));

    expect(rendered.split('\n').at(-1)).toBe('caused by: plain text');
  });

  // A database error carries the statement's parameters, an HTTP client error the request it sent: neither belongs in
  // a log line.
  it('reads only the stack, never the other properties of a cause', () => {
    class ClientError extends Error {
      readonly config = { data: '{"password":"hunter2"}', headers: { Authorization: 'Bearer secret' } };

      constructor(message: string) {
        super(message);

        this.name = 'ClientError';
      }
    }

    const rendered = formatErrorChain(new Error('top', { cause: new ClientError('request failed') }));

    expect(rendered).toContain('caused by: ClientError: request failed');

    expect(rendered).not.toContain('hunter2');

    expect(rendered).not.toContain('Bearer secret');
  });

  it('stops at a circular cause instead of looping', () => {
    const a = new Error('a');

    const b = new Error('b', { cause: a });

    a.cause = b;

    const rendered = formatErrorChain(a);

    expect(rendered.split('\n').filter((line) => line.startsWith('caused by:'))).toEqual([
      `caused by: ${b.stack}`.split('\n')[0],
      'caused by: <circular>',
    ]);
  });

  it('stringifies a non-Error value', () => {
    expect(formatErrorChain('oops')).toBe('oops');
  });
});
