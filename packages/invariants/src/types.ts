/** What checks a rule mechanically. `review` is the absence of one: a person reads the change. */
export type Label = 'unit' | 'type' | 'script' | 'eval';

export type Validation = { label: 'review' } | { label: Label; ref: string };

/** One row of docs/invariants.yaml, with its references exactly as written. */
export type Row = {
  id: string;
  invariant: string;
  implemented: string[];
  validated: Validation[];
};

/** The only way this package reaches a file system: a working tree, a commit, or a test's plain object. */
export type Files = {
  /** The file's text, or undefined when there is no such file. */
  read(path: string): string | undefined;
  isDirectory(path: string): boolean;
  /** Repo-relative paths of the files directly inside a directory. */
  list(dir: string): string[];
};

export type Problem = 'missing-file' | 'not-found' | 'ambiguous';

export type Resolution =
  { ok: true; file: string; line?: number } | { ok: false; problem: Problem; matches?: number };

export type FileChange = {
  /** The file is new in this diff. */
  added: boolean;
  /** Inclusive line ranges, on the head side, that were added or modified. */
  ranges: Array<[number, number]>;
  /** Lines were removed right after this head-side line; 0 means before line 1. */
  deletionsAfter: number[];
};

export type Changes = {
  /** Files that exist at head and differ from base, by repo-relative path. */
  files: Map<string, FileChange>;
  /** Files that exist at base and not at head, sorted. */
  deleted: string[];
};

export type RefState = 'unchanged' | 'changed-above' | 'changed-at-or-below' | 'changed';

export type RefReport = {
  ref: string;
  /** On validated entries. */
  label?: Label;
  file?: string;
  line?: number;
  state?: RefState;
  /** Directory references: the changed and deleted files under it, sorted. */
  changedFiles?: string[];
  problem?: Problem;
};

export type RowReport = {
  id: string;
  invariant: string;
  touched: boolean;
  implementationTouched: boolean;
  validationTouched: boolean;
  /** The row lists `review`. */
  needsReview: boolean;
  implemented: RefReport[];
  /** `review` entries are not references and are left out. */
  validated: RefReport[];
};

export type Walkthrough = {
  /** Every row, in list order. */
  rows: RowReport[];
  /** Changed or deleted files that no reference names and no referenced directory contains, sorted. */
  unlisted: string[];
  problems: Array<{ id: string; ref: string; problem: string }>;
};
