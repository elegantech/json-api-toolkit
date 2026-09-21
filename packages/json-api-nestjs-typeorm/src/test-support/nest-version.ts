import { readFileSync } from 'node:fs';
import { findPackageJSON } from 'node:module';

/**
 * Major version of the `@nestjs/common` actually installed.
 *
 * Test-only, and resolved rather than read from this package's own manifest: the point is what the suite is running
 * against, which the CI compatibility matrix changes under our feet. Nest exports no version constant of its own and
 * does not expose its `package.json` through its `exports` map, so `findPackageJSON` — which exists for exactly this —
 * is what locates it.
 */
const readNestMajor = (): number => {
  const manifestPath = findPackageJSON('@nestjs/common', import.meta.url);

  if (manifestPath === undefined) {
    throw new Error('Could not locate the installed @nestjs/common.');
  }

  const { version } = JSON.parse(readFileSync(manifestPath, 'utf8')) as { version: string };

  const major = Number.parseInt(version.split('.')[0] ?? '', 10);

  if (Number.isNaN(major)) {
    throw new TypeError(`Unreadable @nestjs/common version: ${version}`);
  }

  return major;
};

export const NEST_MAJOR = readNestMajor();

/**
 * Whether the installed Nest predates a feature this package only offers from `major` onwards.
 *
 * Pairs with `describe.skipIf` / `it.skipIf` to gate the tests of a version-gated capability — and, being version-based
 * rather than capability-based, it keeps failing on a supported version where the capability regressed, which a feature
 * probe would quietly skip instead.
 */
export const nestOlderThan = (major: number): boolean => NEST_MAJOR < major;
