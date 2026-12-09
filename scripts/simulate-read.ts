// Writes, or rewrites, the reader page of a corpus that is already on disk.
// `pnpm simulate` writes it at the end of a batch; this is for a corpus
// made before the reader existed, a batch that was stopped, or a page to
// refresh after the template changed.
//
//   pnpm simulate:read corpus/seed-1234
//
// Then open corpus/seed-1234/audit/reader.html in a browser.

import path from 'node:path';
import { writeCorpusReader } from './corpus-reader.ts';

const REPO_ROOT = path.join(import.meta.dirname, '..');

async function main(): Promise<void> {
  const [dir, ...rest] = process.argv.slice(2);
  if (dir === undefined || dir.startsWith('-') || rest.length > 0) {
    console.error('usage: pnpm simulate:read <corpus dir>');
    process.exit(1);
  }
  const { file, runs } = await writeCorpusReader(path.resolve(REPO_ROOT, dir));
  console.log(`simulate:read: ${runs} run(s) in ${path.relative(REPO_ROOT, file)}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
