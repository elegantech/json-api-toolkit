import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const GUARD = path.join(path.dirname(fileURLToPath(import.meta.url)), 'pre-portless.sh');

// The whole guard runs against a fake `portless`, which records how it is called, and a test process in the place of
// the proxy: it never touches the proxy or the state of the machine.
describe('pre-portless', () => {
  /**
   * @type {string}
   */
  let root;

  /**
   * @type {import('node:child_process').ChildProcess[]}
   */
  const proxies = [];

  before(() => {
    // With a space in the path: the guard takes it from the command line of the process.
    root = mkdtempSync(path.join(tmpdir(), 'pre portless-'));

    mkdirSync(path.join(root, 'bin'));

    writeFileSync(
      path.join(root, 'bin/portless'),
      `#!/bin/sh
case "$1" in
    --version) echo 999.1.0 ;;
    get) echo https://app.json-api.localhost:1355 ;;
    *) echo "$*" >> "$CALLS" ;;
esac
`
    );

    chmodSync(path.join(root, 'bin/portless'), 0o755);
  });

  after(() => {
    for (const proxy of proxies) {
      proxy.kill();
    }

    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Installs a fake Portless with that version and returns the path of its CLI.
   *
   * @param {string} name
   * @param {string} version
   */
  function install(name, version) {
    const pkg = path.join(root, name, 'node_modules/portless');

    mkdirSync(path.join(pkg, 'dist'), { recursive: true });

    writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: 'portless', version }));

    writeFileSync(path.join(pkg, 'dist/cli.js'), 'console.log("ready"); setInterval(() => {}, 1000);');

    return path.join(pkg, 'dist/cli.js');
  }

  /**
   * Runs the guard with a proxy started from `script` and returns what it asked Portless for.
   *
   * @param {string} name
   * @param {string} script
   */
  async function runGuard(name, script) {
    const state = path.join(root, name, 'state');

    const calls = path.join(root, name, 'calls');

    const proxy = spawn(process.execPath, [script, 'proxy', 'start', '--foreground', '--port', '1355']);

    proxies.push(proxy);

    await new Promise((resolve) => proxy.stdout.once('data', resolve));

    mkdirSync(state);

    writeFileSync(path.join(state, 'proxy.pid'), String(proxy.pid));

    const { PORTLESS: _bypass, PORTLESS_PORT: _port, PORTLESS_LAN: _lan, ...env } = process.env;

    const { status, stderr } = spawnSync('sh', [GUARD], {
      encoding: 'utf8',
      env: { ...env, PATH: `${path.join(root, 'bin')}:${env.PATH}`, PORTLESS_STATE_DIR: state, CALLS: calls },
    });

    assert.equal(status, 0, stderr);

    return existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : [];
  }

  it('restarts an older proxy started from the path of the package', async () => {
    const cli = install('package', '999.0.9');

    assert.deepEqual(await runGuard('package', cli), ['proxy stop', 'proxy start -p 1355']);
  });

  it('restarts an older proxy started from a symlink, like the one of a global CLI', async () => {
    const link = path.join(root, 'link', 'portless');

    symlinkSync(path.relative(path.dirname(link), install('link', '999.0.9')), link);

    assert.deepEqual(await runGuard('link', link), ['proxy stop', 'proxy start -p 1355']);
  });

  it('leaves a newer proxy alone', async () => {
    const link = path.join(root, 'newer', 'portless');

    symlinkSync(path.relative(path.dirname(link), install('newer', '999.2.0')), link);

    assert.deepEqual(await runGuard('newer', link), ['proxy start -p 1355']);
  });

  it('leaves a process that is not Portless alone', async () => {
    const script = path.join(root, 'other', 'cli.js');

    mkdirSync(path.dirname(script));

    writeFileSync(script, 'console.log("ready"); setInterval(() => {}, 1000);');

    assert.deepEqual(await runGuard('other', script), ['proxy start -p 1355']);
  });
});
