// The `@since NEXT` of a docblock, resolved when a release gives it a number.
//
// A change cannot name the version that will carry it: Changesets decides that when it writes the
// version pull request. So a docblock states `@since NEXT`, and this script, run right after
// `changeset version`, replaces the placeholder with the new version of its package. A package
// the release does not bump keeps its placeholders for the release that does.
import { execFileSync } from 'node:child_process';
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * The placeholder of a `@since` that starts a docblock line, with or without a description after it.
 */
const PLACEHOLDER = /^(?<lead>[\t ]*(?:\/\*)?\*[\t ]*@since[\t ]+)NEXT(?=\s|$)/gm;

/**
 * Replaces the placeholder of every `@since` of a source with a version.
 *
 * @param {string} source
 * @param {string} version
 */
export const resolveSince = (source, version) => source.replaceAll(PLACEHOLDER, (_match, lead) => `${lead}${version}`);

/**
 * Resolves the placeholders in the sources of the packages a release bumped: the ones whose version is no longer the
 * one they had before it. Returns the files it rewrote.
 *
 * @param {string[]} manifests The `package.json` of each package.
 * @param {(manifest: string) => string | undefined} versionBefore The version of a package before the release, or
 *   `undefined` for a package that did not exist.
 */
export const resolvePackages = (manifests, versionBefore) =>
  manifests.flatMap((manifest) => {
    /**
     * @type {{ version?: string }}
     */
    const { version } = JSON.parse(readFileSync(manifest, 'utf8'));

    if (!version || version === versionBefore(manifest)) {
      return [];
    }

    return globSync(path.join(path.dirname(manifest), 'src', '**', '*.ts')).filter((file) => {
      const before = readFileSync(file, 'utf8');

      const after = resolveSince(before, version);

      if (after !== before) {
        writeFileSync(file, after);
      }

      return after !== before;
    });
  });

/**
 * The version a manifest has in the last commit, which `changeset version` has not committed over yet.
 *
 * @param {string} manifest
 *
 * @returns {string | undefined}
 */
const committedVersion = (manifest) => {
  try {
    const committed = execFileSync('git', ['show', `HEAD:${manifest}`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });

    return JSON.parse(committed).version;
  } catch {
    return;
  }
};

if (import.meta.main) {
  /**
   * @type {{ workspaces: { packages: string[] } }}
   */
  const manifest = JSON.parse(readFileSync('package.json', 'utf8'));

  const resolved = resolvePackages(
    manifest.workspaces.packages.flatMap((pattern) => globSync(path.join(pattern, 'package.json'))),
    committedVersion
  );

  // A version is longer than the placeholder: a line that was at the limit no longer fits.
  if (resolved.length > 0) {
    execFileSync(path.join('node_modules', '.bin', 'oxfmt'), resolved, { stdio: 'inherit' });
  }
}
