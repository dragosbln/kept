import type { Files, Label, Resolution } from './types.js';

/** Where eval cases live; an eval reference names a case by id, not by path. */
const CASES_DIR = 'packages/evals/cases';

/** A reference is split at its first `#`: the path before it, the name after it. */
export function splitReference(ref: string): { path: string; name?: string } {
  const cut = ref.indexOf('#');
  return cut === -1 ? { path: ref } : { path: ref.slice(0, cut), name: ref.slice(cut + 1) };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function lineAt(text: string, index: number): number {
  let line = 1;
  for (let position = 0; position < index; position += 1) {
    if (text.charCodeAt(position) === 10) line += 1;
  }
  return line;
}

/**
 * The lines that declare `name` at the top level: column 0, an optional
 * `export`, a declaration keyword, the name, then something that cannot
 * continue an identifier. Indented declarations are somebody's locals.
 */
function declarationLines(text: string, name: string): number[] {
  const pattern = new RegExp(
    `^(?:export[ \\t]+)?(?:async[ \\t]+function|function|const|let|abstract[ \\t]+class|class|type|interface)[ \\t]+${escapeRegExp(name)}(?![A-Za-z0-9_$])`,
    'gm',
  );
  return [...text.matchAll(pattern)].map((match) => lineAt(text, match.index));
}

// describe / it / test, optional dotted modifiers, `(`, then the title as a
// quoted string. A title handed to what `.each(...)` returns comes after a
// second `(` and is not matched: such a test is referenced by its describe.
const TEST_CALL = /\b(?:describe|it|test)(?:\.\w+)*\(\s*(['"`])((?:\\[\s\S]|(?!\1)[^\\])*)\1/g;

function testCallLines(text: string, title: string): number[] {
  const lines: number[] = [];
  for (const match of text.matchAll(TEST_CALL)) {
    const written = (match[2] ?? '').replace(/\\([\s\S])/g, '$1');
    if (written === title) lines.push(lineAt(text, match.index));
  }
  return lines;
}

function one(file: string, lines: number[]): Resolution {
  if (lines.length === 0) return { ok: false, problem: 'not-found' };
  if (lines.length > 1) return { ok: false, problem: 'ambiguous', matches: lines.length };
  const [line] = lines;
  return line === undefined ? { ok: false, problem: 'not-found' } : { ok: true, file, line };
}

function resolveFile(path: string, files: Files): Resolution {
  return files.read(path) === undefined
    ? { ok: false, problem: 'missing-file' }
    : { ok: true, file: path };
}

function resolveDirectory(path: string, files: Files): Resolution {
  const bare = path.replace(/\/+$/, '');
  return files.isDirectory(bare) || files.isDirectory(path)
    ? { ok: true, file: path }
    : { ok: false, problem: 'missing-file' };
}

function resolveNamed(
  path: string,
  name: string,
  files: Files,
  find: (text: string, name: string) => number[],
): Resolution {
  const text = files.read(path);
  if (text === undefined) return { ok: false, problem: 'missing-file' };
  return one(path, find(text, name));
}

function resolveEval(ref: string, files: Files): Resolution {
  const { path: caseId, name: assertionId } = splitReference(ref);
  const caseLine = new RegExp(`^id: ${escapeRegExp(caseId)}$`, 'm');
  const caseFiles = files
    .list(CASES_DIR)
    .filter((file) => file.endsWith('.yaml') || file.endsWith('.yml'))
    .filter((file) => caseLine.test(files.read(file) ?? ''));

  if (caseFiles.length === 0) return { ok: false, problem: 'missing-file' };
  if (caseFiles.length > 1) return { ok: false, problem: 'ambiguous', matches: caseFiles.length };

  const [file] = caseFiles;
  const text = file === undefined ? undefined : files.read(file);
  if (file === undefined || text === undefined) return { ok: false, problem: 'missing-file' };

  const assertionLine = new RegExp(`^[ \\t]+(?:- )?id: ${escapeRegExp(assertionId ?? '')}$`, 'gm');
  return one(
    file,
    [...text.matchAll(assertionLine)].map((match) => lineAt(text, match.index)),
  );
}

/** Where an `implemented` reference points in this tree: a directory, a file, or one top-level declaration. */
export function resolveImplemented(ref: string, files: Files): Resolution {
  const { path, name } = splitReference(ref);
  if (name !== undefined) return resolveNamed(path, name, files, declarationLines);
  return path.endsWith('/') ? resolveDirectory(path, files) : resolveFile(path, files);
}

/** Where a `validated` reference points in this tree; the label says how to read it. */
export function resolveValidated(label: Label, ref: string, files: Files): Resolution {
  if (label === 'eval') return resolveEval(ref, files);
  const { path, name } = splitReference(ref);
  if (label === 'script' || name === undefined) return resolveFile(path, files);
  return resolveNamed(path, name, files, label === 'unit' ? testCallLines : declarationLines);
}
