// The invariants command (docs/specs/0001): a thin shell around
// packages/invariants. It supplies the files, from the working tree or from a
// commit, and the diff from git; every decision is in the package.
//
//   pnpm invariants check      every reference in docs/invariants.yaml resolves
//   pnpm invariants list       the rows, with the current line of every reference
//   pnpm invariants touched    the rows a diff touches, as JSON or markdown

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  ListError,
  parseDiff,
  parseList,
  renderMarkdown,
  resolveImplemented,
  resolveValidated,
  touched,
} from '../packages/invariants/src/index.ts';
import type { Files, Resolution, Row } from '../packages/invariants/src/index.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const LIST = 'docs/invariants.yaml';

function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}

function gitOrUndefined(...args: string[]): string | undefined {
  try {
    return execFileSync('git', args, {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return undefined;
  }
}

const bare = (dir: string): string => dir.replace(/\/+$/, '');

/** The files as they are on disk: what `check` and `list` read. */
function workingTree(): Files {
  const isFile = (file: string): boolean => {
    const full = path.join(ROOT, file);
    return existsSync(full) && statSync(full).isFile();
  };
  return {
    read: (file) => (isFile(file) ? readFileSync(path.join(ROOT, file), 'utf8') : undefined),
    isDirectory: (dir) => {
      const full = path.join(ROOT, bare(dir));
      return existsSync(full) && statSync(full).isDirectory();
    },
    list: (dir) => {
      const full = path.join(ROOT, bare(dir));
      if (!existsSync(full) || !statSync(full).isDirectory()) return [];
      return readdirSync(full, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => `${bare(dir)}/${entry.name}`)
        .toSorted();
    },
  };
}

/** The files as they are in one commit: what `touched` reads, so uncommitted edits cannot change its answer. */
function atCommit(commit: string): Files {
  const typeOf = (file: string): string | undefined =>
    gitOrUndefined('cat-file', '-t', `${commit}:${bare(file)}`)?.trim();
  return {
    read: (file) => (typeOf(file) === 'blob' ? git('show', `${commit}:${file}`) : undefined),
    isDirectory: (dir) => typeOf(dir) === 'tree',
    list: (dir) =>
      (gitOrUndefined('ls-tree', commit, `${bare(dir)}/`) ?? '')
        .split('\n')
        .filter((line) => line.includes(' blob '))
        .map((line) => line.slice(line.indexOf('\t') + 1))
        .toSorted(),
  };
}

function loadRows(text: string | undefined): Row[] {
  if (text === undefined) {
    console.error(`${LIST}: not found`);
    process.exit(1);
  }
  try {
    return parseList(text);
  } catch (error) {
    if (!(error instanceof ListError)) throw error;
    for (const issue of error.issues) console.error(`${LIST}: ${issue.path}: ${issue.message}`);
    process.exit(1);
  }
}

type Resolved = { side: string; ref: string; resolution: Resolution };

function resolveAll(row: Row, files: Files): Resolved[] {
  const out: Resolved[] = row.implemented.map((ref) => ({
    side: 'implemented',
    ref,
    resolution: resolveImplemented(ref, files),
  }));
  for (const validation of row.validated) {
    if (validation.label === 'review') continue;
    out.push({
      side: validation.label,
      ref: validation.ref,
      resolution: resolveValidated(validation.label, validation.ref, files),
    });
  }
  return out;
}

function describe(resolution: Resolution): string {
  if (!resolution.ok) {
    return resolution.matches === undefined
      ? resolution.problem
      : `${resolution.problem} (${resolution.matches} matches)`;
  }
  return resolution.line === undefined ? resolution.file : `${resolution.file}:${resolution.line}`;
}

function check(): void {
  const files = workingTree();
  const rows = loadRows(files.read(LIST));
  let references = 0;
  let problems = 0;
  for (const row of rows) {
    for (const { ref, resolution } of resolveAll(row, files)) {
      references += 1;
      if (resolution.ok) continue;
      problems += 1;
      console.error(`${LIST}: ${row.id}: ${ref}: ${describe(resolution)}`);
    }
  }
  if (problems > 0) {
    console.error(`${LIST}: ${problems} of ${references} references do not resolve`);
    process.exit(1);
  }
  console.log(`${LIST}: ${rows.length} rows, ${references} references, all resolve`);
}

function list(): void {
  const files = workingTree();
  for (const row of loadRows(files.read(LIST))) {
    console.log(`${row.id}  ${row.invariant.replace(/\s*\n\s*/g, ' ').trim()}`);
    for (const { side, ref, resolution } of resolveAll(row, files)) {
      console.log(`  ${side.padEnd(12)} ${describe(resolution).padEnd(64)} ${ref}`);
    }
    if (row.validated.some((validation) => validation.label === 'review')) {
      console.log(`  ${'review'.padEnd(12)} a person reads every change to the implementing code`);
    }
  }
}

function option(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
}

function touchedCommand(args: string[]): void {
  const base = option(args, '--base') ?? 'origin/main';
  const head = git('rev-parse', option(args, '--head') ?? 'HEAD').trim();
  const format = option(args, '--format') ?? 'json';
  const repo = option(args, '--repo') ?? process.env.GITHUB_REPOSITORY;
  if (format !== 'json' && format !== 'markdown') usage();

  const mergeBase = git('merge-base', base, head).trim();
  // quotepath off: a path with non-ASCII characters is printed as it is, not as an escaped string.
  const diff = git(
    '-c',
    'core.quotepath=false',
    'diff',
    '--unified=0',
    '--no-color',
    '--no-ext-diff',
    '--no-renames',
    mergeBase,
    head,
  );
  const files = atCommit(head);
  const listAtHead = files.read(LIST);
  if (listAtHead === undefined)
    console.error(`${LIST} is not in ${head.slice(0, 7)}; using the working tree's list`);
  const rows = loadRows(listAtHead ?? workingTree().read(LIST));
  const walkthrough = touched(rows, parseDiff(diff), files);

  if (format === 'markdown') {
    process.stdout.write(renderMarkdown(walkthrough, repo === undefined ? {} : { repo, head }));
  } else {
    console.log(JSON.stringify({ base: mergeBase, head, ...walkthrough }, null, 2));
  }
  if (walkthrough.problems.length > 0) process.exit(1);
}

function usage(): never {
  console.error(`usage: pnpm invariants <check | list | touched>
  touched  [--base <ref>]  default origin/main
           [--head <ref>]  default HEAD
           [--format json|markdown]
           [--repo owner/name]  for links in markdown; default $GITHUB_REPOSITORY`);
  process.exit(1);
}

const [command, ...rest] = process.argv.slice(2);
if (command === 'check') check();
else if (command === 'list') list();
else if (command === 'touched') touchedCommand(rest);
else usage();
