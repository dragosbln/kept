import { parse } from 'yaml';
import type { Label, Row, Validation } from './types.js';

export type ListIssue = { path: string; message: string };

/** Every issue found in the list, not just the first: one run shows all there is to fix. */
export class ListError extends Error {
  readonly issues: ListIssue[];

  constructor(issues: ListIssue[]) {
    super(
      `invalid invariants list: ${issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`,
    );
    this.name = 'ListError';
    this.issues = issues;
  }
}

const ROW_KEYS = ['id', 'invariant', 'implemented', 'validated'] as const;
const LABELS: readonly Label[] = ['unit', 'type', 'script', 'eval'];
const ID = /^[A-Z]{2}-\d+$/;

function isMapping(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Why a path is not a repo-relative path with forward slashes, or undefined when it is one. */
function pathIssue(path: string): string | undefined {
  if (path === '') return 'the path is empty';
  if (path.includes('\\')) return 'a path uses forward slashes';
  if (path.startsWith('/') || path.startsWith('./'))
    return 'a path is repo-relative: no leading / or ./';
  if (path.split('/').includes('..')) return 'a path has no .. segment';
  return undefined;
}

/** Why a reference does not have one of the forms allowed where it stands, or undefined when it does. */
function referenceIssue(where: 'implemented' | Label, ref: unknown): string | undefined {
  if (typeof ref !== 'string' || ref === '') return 'a reference is a non-empty string';
  const cut = ref.indexOf('#');
  const path = cut === -1 ? ref : ref.slice(0, cut);
  const name = cut === -1 ? undefined : ref.slice(cut + 1);

  if (where === 'eval') {
    if (name === undefined || path === '' || name === '')
      return 'an eval reference is case-id#assertion-id';
    return undefined;
  }

  const issue = pathIssue(path);
  if (issue !== undefined) return issue;
  if (name === '') return 'the name after # is empty';

  const directory = path.endsWith('/');
  if (where === 'implemented') {
    if (directory && name !== undefined) return 'a directory reference has no name';
    return undefined;
  }
  if (directory) return `a ${where} reference names a file, not a directory`;
  if (where === 'script') {
    return name === undefined ? undefined : 'a script reference is a path, with no #name';
  }
  return name === undefined ? `a ${where} reference is path#name` : undefined;
}

/**
 * The rows of docs/invariants.yaml, or a ListError carrying every issue.
 * References are checked for form only; whether they point at something is
 * the resolver's question, asked against a tree.
 */
export function parseList(yamlText: string): Row[] {
  let document: unknown;
  try {
    document = parse(yamlText);
  } catch (error) {
    throw new ListError([
      {
        path: '',
        message: `not valid YAML (${error instanceof Error ? error.message : String(error)})`,
      },
    ]);
  }

  const issues: ListIssue[] = [];
  const issue = (path: string, message: string): void => {
    issues.push({ path, message });
  };

  if (!isMapping(document)) {
    throw new ListError([{ path: '', message: 'the list is a mapping with one key, invariants' }]);
  }
  for (const key of Object.keys(document)) {
    if (key !== 'invariants') issue(key, 'the only top-level key is invariants');
  }
  const list = document.invariants;
  if (!Array.isArray(list) || list.length === 0) {
    issue('invariants', 'invariants is a non-empty list');
    throw new ListError(issues);
  }

  const rows: Row[] = [];
  const seen = new Set<string>();

  for (const [index, entry] of list.entries()) {
    const at = `invariants[${index}]`;
    if (!isMapping(entry)) {
      issue(at, 'a row is a mapping');
      continue;
    }
    for (const key of Object.keys(entry)) {
      if (!(ROW_KEYS as readonly string[]).includes(key)) issue(`${at}.${key}`, 'unknown key');
    }

    const { id, invariant, implemented, validated } = entry;

    if (typeof id !== 'string' || !ID.test(id)) {
      issue(`${at}.id`, 'an id looks like OR-2: two capitals, a dash, digits');
    } else if (seen.has(id)) {
      issue(`${at}.id`, `duplicate id "${id}"`);
    } else {
      seen.add(id);
    }

    if (typeof invariant !== 'string' || invariant.trim() === '') {
      issue(`${at}.invariant`, 'invariant is a non-empty string');
    }

    const implementedRefs: string[] = [];
    if (!Array.isArray(implemented) || implemented.length === 0) {
      issue(`${at}.implemented`, 'implemented is a non-empty list of references');
    } else {
      for (const [position, ref] of implemented.entries()) {
        const problem = referenceIssue('implemented', ref);
        if (problem !== undefined) issue(`${at}.implemented[${position}]`, problem);
        else implementedRefs.push(ref as string);
      }
    }

    const validations: Validation[] = [];
    if (!Array.isArray(validated) || validated.length === 0) {
      issue(`${at}.validated`, 'validated is a non-empty list');
    } else {
      for (const [position, item] of validated.entries()) {
        const where = `${at}.validated[${position}]`;
        if (item === 'review') {
          validations.push({ label: 'review' });
          continue;
        }
        const keys = isMapping(item) ? Object.keys(item) : [];
        const label = keys[0];
        if (!isMapping(item) || keys.length !== 1 || label === undefined) {
          issue(where, 'an entry is the string review, or one label with one reference');
          continue;
        }
        if (!(LABELS as readonly string[]).includes(label)) {
          issue(where, `unknown label "${label}"`);
          continue;
        }
        const problem = referenceIssue(label as Label, item[label]);
        if (problem !== undefined) issue(where, problem);
        else validations.push({ label: label as Label, ref: item[label] as string });
      }
    }

    if (typeof id === 'string' && typeof invariant === 'string') {
      rows.push({ id, invariant, implemented: implementedRefs, validated: validations });
    }
  }

  if (issues.length > 0) throw new ListError(issues);
  return rows;
}
