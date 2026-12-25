// Rewrites the server package's Nest devDependencies to the versions one leg of the
// compatibility matrix wants — or drops the ones that leg cannot install, mapped to null —
// then leaves the install to the caller.
//
// This exists because the toolkit declares `@nestjs/* ^11 || ^12` as peers while
// developing against 12 alone: without legs that install 11, its lowest release included,
// the range is a promise nothing checks — and the first consumer runs 11.
//
// Only CI runs this. It edits package.json in place, so a local run leaves the tree
// dirty; `git checkout` puts it back.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const version = process.argv[2];

if (!version) {
  throw new Error('Usage: node scripts/use-nest-version.mjs <version>   (a file of .github/nest-matrix, e.g. 11)');
}

const mapPath = path.join('.github', 'nest-matrix', `${version}.json`);

const { devDependencies } = JSON.parse(readFileSync(mapPath, 'utf8'));

const manifestPath = path.join('packages', 'json-api-nestjs-typeorm', 'package.json');

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

for (const [name, range] of Object.entries(devDependencies)) {
  if (manifest.devDependencies[name] === undefined) {
    throw new Error(`${mapPath} pins ${name}, which is not a devDependency of the package.`);
  }

  if (range === null) {
    delete manifest.devDependencies[name];
  } else {
    manifest.devDependencies[name] = range;
  }
}

writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

// The runner log is the only place this reports what it pinned, so writing it out is the point.
process.stdout.write(
  `Nest ${version}: ${Object.entries(devDependencies)
    .map(([name, range]) => (range === null ? `${name} dropped` : `${name}@${range}`))
    .join(', ')}\n`
);
