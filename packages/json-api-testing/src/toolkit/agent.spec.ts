import { createServer } from 'node:http';
import { describe, expect, it } from 'vitest';

import { jsonApiAgent } from './agent.js';

const JSON_API_MEDIA_TYPE = 'application/vnd.api+json';

interface IEchoPayload {
  method: string;
  url: string;
  headers: Record<string, unknown>;
  body: string;
}

const isEchoPayload = (value: unknown): value is IEchoPayload =>
  typeof value === 'object' && value !== null && 'method' in value && 'url' in value && 'headers' in value;

const echoOf = (body: unknown): IEchoPayload => {
  if (!isEchoPayload(body)) {
    throw new TypeError('Expected the echo payload the test server responds with');
  }

  return body;
};

/**
 * Plain `node:http` server echoing method, url, headers and raw body as JSON — supertest binds it to an ephemeral port
 * per request, so nothing to start or stop.
 */
const server = createServer((incoming, outgoing) => {
  const chunks: Buffer[] = [];

  incoming.on('data', (chunk: Buffer) => {
    chunks.push(chunk);
  });

  incoming.on('end', () => {
    outgoing.setHeader('Content-Type', 'application/json');

    outgoing.end(
      JSON.stringify({
        method: incoming.method,
        url: incoming.url,
        headers: incoming.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      })
    );
  });
});

describe('jsonApiAgent', () => {
  it('presets the Accept header on GET and serializes the query', async () => {
    const response = await jsonApiAgent(server).get('/articles', {
      query: { page: { number: 2 }, sort: '-createdAt' },
    });

    const payload = echoOf(response.body);

    expect(payload.method).toBe('GET');

    expect(payload.url).toBe('/articles?page[number]=2&sort=-createdAt');

    expect(payload.headers.accept).toBe(JSON_API_MEDIA_TYPE);
  });

  it('sends documents with JSON:API content negotiation on POST and PATCH', async () => {
    const document = { data: { type: 'articles', attributes: { title: 'Hello' } } };

    const postResponse = await jsonApiAgent(server).post('/articles', document);

    const posted = echoOf(postResponse.body);

    expect(posted.method).toBe('POST');

    expect(posted.headers.accept).toBe(JSON_API_MEDIA_TYPE);

    expect(posted.headers['content-type']).toBe(JSON_API_MEDIA_TYPE);

    expect(JSON.parse(posted.body)).toEqual(document);

    const patchResponse = await jsonApiAgent(server).patch('/articles/1', document);

    const patched = echoOf(patchResponse.body);

    expect(patched.method).toBe('PATCH');

    expect(patched.headers['content-type']).toBe(JSON_API_MEDIA_TYPE);
  });

  it('presets the Accept header on DELETE', async () => {
    const response = await jsonApiAgent(server).delete('/articles/1');

    const payload = echoOf(response.body);

    expect(payload.method).toBe('DELETE');

    expect(payload.headers.accept).toBe(JSON_API_MEDIA_TYPE);
  });

  it('applies bearer and default headers, letting defaults override presets', async () => {
    const agent = jsonApiAgent(server, { bearer: 'secret', headers: { Accept: 'application/json' } });

    const response = await agent.get('/articles');

    const payload = echoOf(response.body);

    expect(payload.headers.authorization).toBe('Bearer secret');

    expect(payload.headers.accept).toBe('application/json');
  });

  it('derives agents with merged defaults via with()', async () => {
    const base = jsonApiAgent(server, { bearer: 'first', headers: { 'X-Tenant': 'acme' } });

    const derived = base.with({ bearer: 'second', headers: { 'X-Extra': '1' } });

    const derivedResponse = await derived.get('/articles');

    const payload = echoOf(derivedResponse.body);

    expect(payload.headers.authorization).toBe('Bearer second');

    expect(payload.headers['x-tenant']).toBe('acme');

    expect(payload.headers['x-extra']).toBe('1');

    // The original agent keeps its own defaults.
    const baseResponse = await base.get('/articles');

    const original = echoOf(baseResponse.body);

    expect(original.headers.authorization).toBe('Bearer first');

    expect(original.headers['x-extra']).toBeUndefined();
  });
});
