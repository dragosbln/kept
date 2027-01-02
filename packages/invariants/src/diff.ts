import type { Changes, FileChange } from './types.js';

const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

type Pending = FileChange & { path: string | undefined; deleted: boolean };

/** `a/P b/P` without renames: the two halves are the same path, so its length is known even when it contains ` b/`. */
function pathFromGitHeader(rest: string): string | undefined {
  const length = (rest.length - 5) / 2;
  if (Number.isInteger(length) && length > 0) {
    const path = rest.slice(2, 2 + length);
    if (rest === `a/${path} b/${path}`) return path;
  }
  const match = /^a\/(.+) b\/(.+)$/.exec(rest);
  return match?.[2];
}

/** The path on a `---` or `+++` line; git puts a tab after a path that contains a space. */
function headerPath(line: string, prefix: string): string {
  return line.slice(prefix.length).replace(/\t$/, '');
}

/**
 * The changed lines of `git diff --unified=0 --no-color --no-ext-diff
 * --no-renames <base> <head>`, on the head side. A hunk that only removes
 * lines has nothing on that side, so it is kept as the line it sits after.
 */
export function parseDiff(diffText: string): Changes {
  const files = new Map<string, FileChange>();
  const deleted: string[] = [];
  let current: Pending | undefined;
  // Inside a file's hunks a removed line may itself start with `--- `; only
  // the lines before the first hunk are headers.
  let inHunks = false;

  const close = (): void => {
    if (current?.path === undefined) return;
    if (current.deleted) deleted.push(current.path);
    else {
      files.set(current.path, {
        added: current.added,
        ranges: current.ranges,
        deletionsAfter: current.deletionsAfter,
      });
    }
  };

  for (const line of diffText.split('\n')) {
    if (line.startsWith('diff --git ')) {
      close();
      current = {
        path: pathFromGitHeader(line.slice('diff --git '.length)),
        added: false,
        deleted: false,
        ranges: [],
        deletionsAfter: [],
      };
      inHunks = false;
      continue;
    }
    if (current === undefined) continue;

    const hunk = HUNK.exec(line);
    if (hunk !== null) {
      inHunks = true;
      const start = Number(hunk[1]);
      const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
      if (count === 0) current.deletionsAfter.push(start);
      else current.ranges.push([start, start + count - 1]);
      continue;
    }
    if (inHunks) continue;

    if (line.startsWith('new file mode')) current.added = true;
    else if (line.startsWith('deleted file mode')) current.deleted = true;
    else if (line.startsWith('--- a/')) current.path ??= headerPath(line, '--- a/');
    else if (line === '+++ /dev/null') current.deleted = true;
    else if (line.startsWith('+++ b/')) current.path = headerPath(line, '+++ b/');
    else if (line === '--- /dev/null') current.added = true;
  }
  close();

  return { files, deleted: deleted.toSorted() };
}
