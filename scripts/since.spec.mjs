import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { resolvePackages, resolveSince } from './since.mjs';

const docblock = (...lines) => ['/**', ...lines.map((line) => ` * ${line}`), ' */'].join('\n');

describe('resolveSince', () => {
  it('replaces the placeholder of a declaration and of a member', () => {
    const source = [
      docblock('Options of a request.', '', '@since NEXT'),
      'export interface Options {',
      '  /**',
      '   * @since NEXT',
      '   */',
      '  depth?: number;',
      '}',
    ].join('\n');

    assert.equal(
      resolveSince(source, '1.2.0'),
      [
        docblock('Options of a request.', '', '@since 1.2.0'),
        'export interface Options {',
        '  /**',
        '   * @since 1.2.0',
        '   */',
        '  depth?: number;',
        '}',
      ].join('\n')
    );
  });

  it('keeps the description of a change', () => {
    assert.equal(
      resolveSince(docblock('@since 0.1.0', '@since NEXT Accepts a separator.'), '1.2.0'),
      docblock('@since 0.1.0', '@since 1.2.0 Accepts a separator.')
    );
  });

  it('leaves the versions already written', () => {
    const source = docblock('@since 0.1.0', '@since 0.4.0 Accepts a separator.');

    assert.equal(resolveSince(source, '1.2.0'), source);
  });

  it('leaves the word outside a `@since`', () => {
    const source = [docblock('Returns the NEXT page.', '', '@see NEXT'), "export const NEXT = '@since NEXT';"].join(
      '\n'
    );

    assert.equal(resolveSince(source, '1.2.0'), source);
  });
});

describe('resolvePackages', () => {
  let root;

  const write = (file, content) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });

    writeFileSync(path.join(root, file), content);

    return path.join(root, file);
  };

  const read = (file) => readFileSync(path.join(root, file), 'utf8');

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'since-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('resolves the placeholders of a bumped package with its new version', () => {
    const manifest = write('core/package.json', JSON.stringify({ version: '1.2.0' }));

    write('core/src/index.ts', docblock('@since NEXT'));

    write('core/src/query/page.ts', docblock('@since NEXT'));

    write('core/src/constants.ts', docblock('@since 0.1.0'));

    const resolved = resolvePackages([manifest], () => '1.1.0');

    assert.deepEqual(resolved.toSorted(), [
      path.join(root, 'core/src/index.ts'),
      path.join(root, 'core/src/query/page.ts'),
    ]);

    assert.equal(read('core/src/index.ts'), docblock('@since 1.2.0'));

    assert.equal(read('core/src/query/page.ts'), docblock('@since 1.2.0'));
  });

  it('gives each package its own version', () => {
    const core = write('core/package.json', JSON.stringify({ version: '1.2.0' }));

    const testing = write('testing/package.json', JSON.stringify({ version: '1.1.1' }));

    write('core/src/index.ts', docblock('@since NEXT'));

    write('testing/src/index.ts', docblock('@since NEXT'));

    resolvePackages([core, testing], () => '1.1.0');

    assert.equal(read('core/src/index.ts'), docblock('@since 1.2.0'));

    assert.equal(read('testing/src/index.ts'), docblock('@since 1.1.1'));
  });

  it('keeps the placeholders of a package the release does not bump', () => {
    const manifest = write('core/package.json', JSON.stringify({ version: '1.1.0' }));

    write('core/src/index.ts', docblock('@since NEXT'));

    assert.deepEqual(
      resolvePackages([manifest], () => '1.1.0'),
      []
    );

    assert.equal(read('core/src/index.ts'), docblock('@since NEXT'));
  });

  it('resolves the placeholders of a package released for the first time', () => {
    const manifest = write('core/package.json', JSON.stringify({ version: '0.1.0' }));

    write('core/src/index.ts', docblock('@since NEXT'));

    resolvePackages([manifest], () => {});

    assert.equal(read('core/src/index.ts'), docblock('@since 0.1.0'));
  });
});
