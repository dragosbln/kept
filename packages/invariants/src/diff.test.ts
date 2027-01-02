// parseDiff (spec 0001, "The changed lines of a diff"), written from the
// spec before any implementation exists.
//
// Every case is the text of a diff, given as its lines, and the whole
// expected Changes. The texts are what
// `git diff --unified=0 --no-color --no-ext-diff --no-renames <base> <head>`
// printed for a small throwaway repository, copied unchanged: the index
// lines, the text git repeats after the second `@@`, and the marker for a
// missing final line break are all its own.

import { describe, expect, it } from 'vitest';
import { parseDiff, type Changes, type FileChange } from './index.js';

type Case = {
  rule: string;
  /** The lines of the diff; each ends with a line break in the text. */
  diff: string[];
  expected: Changes;
};

/** Changes from the head-side files by path, and the deleted paths. */
function changes(files: Record<string, FileChange>, deleted: string[]): Changes {
  return { files: new Map(Object.entries(files)), deleted };
}

function textOf(lines: string[]): string {
  return lines.map((line) => `${line}\n`).join('');
}

/** One test per case: the whole result equals the expected one. */
function check(cases: Case[]): void {
  for (const { rule, diff, expected } of cases) {
    it(rule, () => {
      expect(parseDiff(textOf(diff))).toEqual(expected);
    });
  }
}

describe('parseDiff: files', () => {
  check([
    {
      rule: 'an empty diff: no files',
      diff: [],
      expected: changes({}, []),
    },
    {
      rule: 'an added file: `added`, one range over all of its lines; the path comes from the `+++ b/` line',
      diff: [
        'diff --git a/src/added.ts b/src/added.ts',
        'new file mode 100644',
        'index 0000000..0a58eb3',
        '--- /dev/null',
        '+++ b/src/added.ts',
        '@@ -0,0 +1,3 @@',
        '+new one',
        '+new two',
        '+new three',
      ],
      expected: changes(
        { 'src/added.ts': { added: true, ranges: [[1, 3]], deletionsAfter: [] } },
        [],
      ),
    },
    {
      rule: 'a deleted file: under `deleted` and not under `files`; the path comes from the `--- a/` line',
      diff: [
        'diff --git a/src/removed.ts b/src/removed.ts',
        'deleted file mode 100644',
        'index 445cea2..0000000',
        '--- a/src/removed.ts',
        '+++ /dev/null',
        '@@ -1,2 +0,0 @@',
        '-old one',
        '-old two',
      ],
      expected: changes({}, ['src/removed.ts']),
    },
    {
      rule: 'several files: each under its own path, the deleted ones sorted',
      diff: [
        'diff --git a/README.md b/README.md',
        'index 68eb9e6..189ce6b 100644',
        '--- a/README.md',
        '+++ b/README.md',
        '@@ -3,0 +4 @@ One line.',
        '+Another line.',
        'diff --git a/lib/removed.ts b/lib/removed.ts',
        'deleted file mode 100644',
        'index 445cea2..0000000',
        '--- a/lib/removed.ts',
        '+++ /dev/null',
        '@@ -1,2 +0,0 @@',
        '-old one',
        '-old two',
        'diff --git a/src/added.ts b/src/added.ts',
        'new file mode 100644',
        'index 0000000..92d56ff',
        '--- /dev/null',
        '+++ b/src/added.ts',
        '@@ -0,0 +1,2 @@',
        '+new one',
        '+new two',
        'diff --git a/src/removed.ts b/src/removed.ts',
        'deleted file mode 100644',
        'index a90e482..0000000',
        '--- a/src/removed.ts',
        '+++ /dev/null',
        '@@ -1 +0,0 @@',
        '-old one',
      ],
      expected: changes(
        {
          'README.md': { added: false, ranges: [[4, 4]], deletionsAfter: [] },
          'src/added.ts': { added: true, ranges: [[1, 2]], deletionsAfter: [] },
        },
        ['lib/removed.ts', 'src/removed.ts'],
      ),
    },
  ]);
});

describe('parseDiff: a hunk header is `@@ -a,b +c,d @@`', () => {
  check([
    {
      rule: 'a modification: the range `[c, c + d - 1]`',
      diff: [
        'diff --git a/src/modified.ts b/src/modified.ts',
        'index b566061..e20484e 100644',
        '--- a/src/modified.ts',
        '+++ b/src/modified.ts',
        '@@ -3,2 +3,2 @@ two',
        '-three',
        '-four',
        '+THREE',
        '+FOUR',
      ],
      expected: changes(
        { 'src/modified.ts': { added: false, ranges: [[3, 4]], deletionsAfter: [] } },
        [],
      ),
    },
    {
      rule: 'a pure addition: the range of the added lines',
      diff: [
        'diff --git a/src/grown.ts b/src/grown.ts',
        'index f384549..7834547 100644',
        '--- a/src/grown.ts',
        '+++ b/src/grown.ts',
        '@@ -2,0 +3,2 @@ two',
        '+new one',
        '+new two',
      ],
      expected: changes(
        { 'src/grown.ts': { added: false, ranges: [[3, 4]], deletionsAfter: [] } },
        [],
      ),
    },
    {
      rule: 'a pure deletion: `d` is 0, so no range, and `c` goes to `deletionsAfter`',
      diff: [
        'diff --git a/src/shrunk.ts b/src/shrunk.ts',
        'index b2f931a..7285da4 100644',
        '--- a/src/shrunk.ts',
        '+++ b/src/shrunk.ts',
        '@@ -3,2 +2,0 @@ two',
        '-three',
        '-four',
      ],
      expected: changes({ 'src/shrunk.ts': { added: false, ranges: [], deletionsAfter: [2] } }, []),
    },
    {
      rule: 'a pure deletion at the top of the file: `deletionsAfter` holds 0, before line 1',
      diff: [
        'diff --git a/src/beheaded.ts b/src/beheaded.ts',
        'index 4cb29ea..2bdf67a 100644',
        '--- a/src/beheaded.ts',
        '+++ b/src/beheaded.ts',
        '@@ -1,2 +0,0 @@',
        '-one',
        '-two',
      ],
      expected: changes(
        { 'src/beheaded.ts': { added: false, ranges: [], deletionsAfter: [0] } },
        [],
      ),
    },
    {
      rule: 'missing counts, `b` and `d`: each is 1, one line for one line',
      diff: [
        'diff --git a/src/one-for-one.ts b/src/one-for-one.ts',
        'index 4cb29ea..ddc897f 100644',
        '--- a/src/one-for-one.ts',
        '+++ b/src/one-for-one.ts',
        '@@ -2 +2 @@ one',
        '-two',
        '+TWO',
      ],
      expected: changes(
        { 'src/one-for-one.ts': { added: false, ranges: [[2, 2]], deletionsAfter: [] } },
        [],
      ),
    },
    {
      rule: 'a missing `b` with `d` 0: one line removed',
      diff: [
        'diff --git a/src/one-removed.ts b/src/one-removed.ts',
        'index f384549..4cb29ea 100644',
        '--- a/src/one-removed.ts',
        '+++ b/src/one-removed.ts',
        '@@ -4 +3,0 @@ three',
        '-four',
      ],
      expected: changes(
        { 'src/one-removed.ts': { added: false, ranges: [], deletionsAfter: [3] } },
        [],
      ),
    },
    {
      rule: 'a missing `d` with `b` 0: one line added',
      diff: [
        'diff --git a/src/one-added.ts b/src/one-added.ts',
        'index 4cb29ea..f384549 100644',
        '--- a/src/one-added.ts',
        '+++ b/src/one-added.ts',
        '@@ -3,0 +4 @@ three',
        '+four',
      ],
      expected: changes(
        { 'src/one-added.ts': { added: false, ranges: [[4, 4]], deletionsAfter: [] } },
        [],
      ),
    },
    {
      rule: 'a missing `b`: one line replaced by three',
      diff: [
        'diff --git a/src/one-for-three.ts b/src/one-for-three.ts',
        'index 4cb29ea..f6361f4 100644',
        '--- a/src/one-for-three.ts',
        '+++ b/src/one-for-three.ts',
        '@@ -2 +2,3 @@ one',
        '-two',
        '+TWO A',
        '+TWO B',
        '+TWO C',
      ],
      expected: changes(
        { 'src/one-for-three.ts': { added: false, ranges: [[2, 4]], deletionsAfter: [] } },
        [],
      ),
    },
    {
      rule: 'a missing `d`: three lines replaced by one',
      diff: [
        'diff --git a/src/three-for-one.ts b/src/three-for-one.ts',
        'index b2f931a..0dfc626 100644',
        '--- a/src/three-for-one.ts',
        '+++ b/src/three-for-one.ts',
        '@@ -2,3 +2 @@ one',
        '-two',
        '-three',
        '-four',
        '+MIDDLE',
      ],
      expected: changes(
        { 'src/three-for-one.ts': { added: false, ranges: [[2, 2]], deletionsAfter: [] } },
        [],
      ),
    },
    {
      rule: 'several hunks in one file: a range or a deletion for each, in the order of the hunks',
      diff: [
        'diff --git a/src/several.ts b/src/several.ts',
        'index 2f0b8ee..ce37b6b 100644',
        '--- a/src/several.ts',
        '+++ b/src/several.ts',
        '@@ -2 +2,2 @@ a',
        '-b',
        '+B1',
        '+B2',
        '@@ -5,2 +5,0 @@ d',
        '-e',
        '-f',
        '@@ -9,0 +9 @@ i',
        '+new',
        '@@ -12 +12 @@ k',
        '-l',
        '+L',
      ],
      expected: changes(
        {
          'src/several.ts': {
            added: false,
            ranges: [
              [2, 3],
              [9, 9],
              [12, 12],
            ],
            deletionsAfter: [5],
          },
        },
        [],
      ),
    },
    {
      rule: 'the marker for a missing final line break is not a change',
      diff: [
        'diff --git a/src/no-final-newline.ts b/src/no-final-newline.ts',
        'index 54d55bf..2090089 100644',
        '--- a/src/no-final-newline.ts',
        '+++ b/src/no-final-newline.ts',
        '@@ -3 +3 @@ two',
        '-three',
        '\\ No newline at end of file',
        '+THREE',
        '\\ No newline at end of file',
      ],
      expected: changes(
        { 'src/no-final-newline.ts': { added: false, ranges: [[3, 3]], deletionsAfter: [] } },
        [],
      ),
    },
  ]);
});

describe('parseDiff: a changed file with no hunk has no ranges and no deletions', () => {
  // Git prints no `---` or `+++` line for these, so the path has to come
  // from another line; the `diff --git` line has it every time. The spec
  // names the binary file and the mode change; the last three follow from
  // what `files`, `added` and `deleted` are said to hold.
  check([
    {
      rule: 'a binary file',
      diff: [
        'diff --git a/assets/logo.png b/assets/logo.png',
        'index 981fc64..226d2b1 100644',
        'Binary files a/assets/logo.png and b/assets/logo.png differ',
      ],
      expected: changes(
        { 'assets/logo.png': { added: false, ranges: [], deletionsAfter: [] } },
        [],
      ),
    },
    {
      rule: 'a mode change',
      diff: ['diff --git a/scripts/run.sh b/scripts/run.sh', 'old mode 100644', 'new mode 100755'],
      expected: changes({ 'scripts/run.sh': { added: false, ranges: [], deletionsAfter: [] } }, []),
    },
    {
      rule: 'a new empty file: `added`',
      diff: [
        'diff --git a/src/empty.ts b/src/empty.ts',
        'new file mode 100644',
        'index 0000000..e69de29',
      ],
      expected: changes({ 'src/empty.ts': { added: true, ranges: [], deletionsAfter: [] } }, []),
    },
    {
      rule: 'a new binary file: `added`',
      diff: [
        'diff --git a/assets/added.png b/assets/added.png',
        'new file mode 100644',
        'index 0000000..ec897cc',
        'Binary files /dev/null and b/assets/added.png differ',
      ],
      expected: changes(
        { 'assets/added.png': { added: true, ranges: [], deletionsAfter: [] } },
        [],
      ),
    },
    {
      rule: 'a deleted binary file: under `deleted`',
      diff: [
        'diff --git a/assets/removed.png b/assets/removed.png',
        'deleted file mode 100644',
        'index 43cfa75..0000000',
        'Binary files a/assets/removed.png and /dev/null differ',
      ],
      expected: changes({}, ['assets/removed.png']),
    },
  ]);
});
