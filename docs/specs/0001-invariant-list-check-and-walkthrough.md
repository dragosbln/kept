# 0001. Invariant list: reference check and walkthrough structure

Status: approved by the maintainer on 2027-01-02; clarified while the
tests were written, see the last two sections
Date: 2027-01-02

## Problem

`docs/invariants.yaml` lists the rules that must keep holding, where each
one is implemented and where it is validated. Two things are missing.

- Nothing checks that a reference still points at something. A rename or
  a move leaves the list wrong and nobody notices.
- A reviewer cannot see from a pull request which listed rules it touches,
  or jump to their code.

## What this delivers

One internal package, `packages/invariants`, and one command with three
subcommands.

- `check`: every reference in the list resolves to exactly one place.
- `list`: the rows, with the current line of every reference.
- `touched`: for a diff, which rows it touches, as a JSON structure or as
  markdown for a pull request.

Line numbers are computed from names every time. Nothing writes them
back. There is no parser: a name is found by exact text match, and a name
that is missing or matches more than once is refused, never guessed.

## The list

```yaml
invariants:
  - id: OR-2
    invariant: One or two sentences, in human terms.
    implemented:
      - packages/evals/src/run/runner.ts#verdictFor
    validated:
      - unit: 'packages/evals/src/run/runner.test.ts#verdictFor (the stability rule)'
      - review
```

`parseList(yamlText)` returns the rows or throws `ListError`, whose
`issues` holds every issue found, each with the `path` of the offending
value (`invariants[2].validated[0]`) and a free-form `message`.

```ts
type Row = {
  id: string;
  invariant: string;
  /** The references exactly as written in the list. */
  implemented: string[];
  validated: Array<
    | { label: 'review' }
    | { label: 'unit' | 'type' | 'script' | 'eval'; ref: string }
  >;
};
```

| Value         | Rule                                                                                                            |
| ------------- | --------------------------------------------------------------------------------------------------------------- |
| top level     | a mapping with one key, `invariants`: a non-empty list                                                          |
| row           | exactly the keys `id`, `invariant`, `implemented`, `validated`; any other key is an issue                       |
| `id`          | matches `^[A-Z]{2}-\d+$`, unique in the list                                                                    |
| `invariant`   | a non-empty string                                                                                              |
| `implemented` | a non-empty list of references                                                                                  |
| `validated`   | a non-empty list; each entry is the string `review` or a mapping with exactly one key, a label, and a reference |
| label         | `unit`, `type`, `script` or `eval`                                                                              |
| reference     | a non-empty string; a path in it is repo-relative with forward slashes, no leading `/` or `./`, no `..` segment |

A reference is split at its first `#`: the part before is the path, the
part after is the name. Which forms are allowed:

| Where         | Allowed forms                                   |
| ------------- | ----------------------------------------------- |
| `implemented` | `dir/` (ends with `/`), `path`, `path#name`     |
| `unit`        | `path#title`                                    |
| `type`        | `path#name`                                     |
| `script`      | `path`                                          |
| `eval`        | `case-id#assertion-id` (no path: see resolving) |

## Resolving a reference

`resolveImplemented(ref, files)` and `resolveValidated(label, ref, files)`
return `{ ok: true, file, line? }` or `{ ok: false, problem, matches? }`.
`line` is 1-based and is absent for a file or a directory. `problem` is
`missing-file`, `not-found` or `ambiguous`; `matches` is the count when
ambiguous.

| Reference                      | Resolves to                                                                                   |
| ------------------------------ | --------------------------------------------------------------------------------------------- |
| `dir/`                         | that directory; `missing-file` when it is not one                                             |
| `path`                         | that file; `missing-file` when it does not exist                                              |
| `path#name`, declaration       | the one line in the file that declares `name` at the top level                                |
| `path#title`, label `unit`     | the one `describe`, `it` or `test` call in the file whose title is exactly `title`            |
| `case-id#assertion-id`, `eval` | the one case file whose id is `case-id`, and in it the one line that gives `id: assertion-id` |

**A top-level declaration of `name`** is a line that starts at column 0
with an optional `export `, then one of `function`, `async function`,
`const`, `let`, `class`, `abstract class`, `type`, `interface`, then
`name`, then a character that cannot continue an identifier. Indented
declarations do not count. `export default` and `declare` forms are not
supported. The line is the line of that match.

**A test call titled `title`** is `describe`, `it` or `test`, optionally
followed by dotted modifiers (`.skip`, `.only`, `.each`, and so on), then
`(`, optional whitespace including line breaks, then a string in single,
double or backtick quotes whose content equals `title` after `\x` is
read as `x`. The line is the line where `describe`, `it` or `test`
starts. A title passed to the function that `.each(...)` returns is not
matched; reference the enclosing `describe`.

**An eval reference** looks in `packages/evals/cases/`, in files ending
`.yaml` or `.yml`. The case file is the one containing a line that is
exactly `id: case-id` at column 0: none is `missing-file`, several is
`ambiguous`. In that file, the assertion line is the one indented line
that, after an optional `- `, is exactly `id: assertion-id`: none is
`not-found`, several is `ambiguous`.

Zero matches is `not-found`. More than one is `ambiguous`.

`files` is the only way these functions reach the file system:

```ts
type Files = {
  /** The file's text, or undefined when there is no such file. */
  read(path: string): string | undefined;
  isDirectory(path: string): boolean;
  /** Repo-relative paths of the files directly inside a directory. */
  list(dir: string): string[];
};
```

## The changed lines of a diff

`parseDiff(diffText)` reads the output of
`git diff --unified=0 --no-color --no-ext-diff --no-renames <base> <head>`
and returns:

```ts
type Changes = {
  /** Files that exist at head and differ from base, by repo-relative path. */
  files: Map<string, FileChange>;
  /** Files that exist at base and not at head, sorted. */
  deleted: string[];
};
type FileChange = {
  /** The file is new in this diff. */
  added: boolean;
  /** Inclusive line ranges, on the head side, that were added or modified. */
  ranges: Array<[number, number]>;
  /** Lines were removed right after this head-side line; 0 means before line 1. */
  deletionsAfter: number[];
};
```

A hunk header is `@@ -a,b +c,d @@`; a missing `b` or `d` is 1. When `d`
is 0 the hunk only removes lines and adds `c` to `deletionsAfter`.
Otherwise it adds the range `[c, c + d - 1]`. The path comes from the
`+++ b/` line, or from the `--- a/` line for a deleted file. A file with
no hunk (a binary file, a mode change, an empty new file) prints neither
line, so its path comes from the `diff --git` line; it has no ranges and
no deletions. The line `\ No newline at end of file` changes nothing.

## Which rows a diff touches

`touched(rows, changes, files)` resolves every reference against `files`
(the tree at head) and gives each a state.

| Reference          | State                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------ |
| does not resolve   | no state; reported under `problems`                                                                    |
| directory          | `changed` when a changed or deleted file lies under it, else `unchanged`                               |
| file, no name      | `changed` when the file is in `changes.files`, else `unchanged`                                        |
| named, at line `L` | `unchanged` when the file is not in `changes.files`                                                    |
|                    | `changed-at-or-below` when the file is new, or has no ranges and no deletions                          |
|                    | `changed-at-or-below` when a range ends at `L` or later, or a `deletionsAfter` value is `L` or greater |
|                    | `changed-above` otherwise: every change sits above the definition, so its text is intact               |

A row is touched when any of its references is `changed` or
`changed-at-or-below`. `changed-above` does not touch a row.

```ts
type Walkthrough = {
  /** Every row, in list order. */
  rows: RowReport[];
  /** Changed or deleted files that no reference names and no referenced directory contains, sorted. */
  unlisted: string[];
  problems: Array<{ id: string; ref: string; problem: string }>;
};
type RowReport = {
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
type RefReport = {
  ref: string;
  /** On validated entries. */
  label?: 'unit' | 'type' | 'script' | 'eval';
  file?: string;
  line?: number;
  state?:
    'unchanged' | 'changed-above' | 'changed-at-or-below' | 'changed';
  /** Directory references: the changed and deleted files under it, sorted. */
  changedFiles?: string[];
  problem?: 'missing-file' | 'not-found' | 'ambiguous';
};
```

The same input always gives the same output: no timestamps, no absolute
paths, fixed ordering.

## The markdown view

`renderMarkdown(walkthrough, { repo, head })` renders only the touched
rows. With `repo` (`owner/name`) and `head` (a commit) it links each
reference to that commit; without both it prints `file:line`.

```markdown
## Invariants touched

### OR-2

A case's verdict comes from all of its runs.

- implemented: [`packages/evals/src/run/runner.ts#verdictFor`](https://github.com/owner/name/blob/abc123/packages/evals/src/run/runner.ts#L296): changed at or below the definition
- validated, unit: [`packages/evals/src/run/runner.test.ts#verdictFor (the stability rule)`](https://github.com/owner/name/blob/abc123/packages/evals/src/run/runner.test.ts#L733): unchanged
- validated, review: a person reads every change to the implementing code

## Changed files with no listed invariant

- `packages/evals/src/report/reporter.ts`
```

- The invariant text is one paragraph: line breaks become spaces.
- State phrases: `unchanged`, `file changed above the definition`,
  `changed at or below the definition`, `changed`. A directory reference
  adds the count, as in `changed (2 files)`, and links with `/tree/` in
  place of `/blob/`. A reference with no line links without `#L`.
- Without `repo` or `head` a target is the reference in backticks,
  followed by `(file:line)` when it has a line.
- A reference with a problem reads `` `ref`: problem: not-found ``.
- When no row is touched the first section's body is `None.` The second
  section's body is `None.` when it is empty.
- A third section, `## Problems`, appears only when there are problems,
  one bullet each: ``OR-2 `ref`: not-found``.
- Sections are separated by one blank line and the output ends with one
  line break.

## The command

`scripts/invariants.ts`, run as `pnpm invariants <subcommand>`. It is a
thin shell around the package: it reads files and runs git.

| Subcommand | What it does                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------- |
| `check`    | reads the working tree; prints every list issue and unresolved reference; exits 1 if there is any, else 0                 |
| `list`     | prints every row with `file:line` for each reference                                                                      |
| `touched`  | `--base` (default `origin/main`), `--head` (default `HEAD`), `--format json` (default) or `markdown`, `--repo owner/name` |

`touched` diffs the merge base of `--base` and `--head` against `--head`,
reads files at `--head` through git, prints to standard output, and
exits 1 only when the walkthrough has problems.

The JSON output adds `base` (the merge base) and `head` (the commit)
beside the walkthrough's keys. When the list does not exist at `--head`,
`touched` uses the working tree's list and says so on standard error;
that is what lets it run on a diff older than the list.

`pnpm check` gains `check:invariants`, so CI runs it on every pull
request with no workflow change. The pre-commit hook gains the same step.

## Files this may touch

- `packages/invariants/**` (new)
- `scripts/invariants.ts` (new)
- `package.json`: the `invariants` and `check:invariants` scripts, and
  `check`
- `pnpm-lock.yaml`: the new package's entry
- `.githooks/pre-commit`: one added step. Reason: an unresolved reference
  is cheap to detect and should stop a commit, like a formatting error.
- `docs/invariants.yaml`: only to correct a reference the check refuses

## Tests first

A session that has not seen the implementation writes these from this
spec, and they are committed before any implementation. Tests import
only from `packages/invariants/src/index.ts` and use in-memory `Files`.

- `list.test.ts`: one valid list, and one case per rule in the list
  tables.
- `resolve.test.ts`: a table of file text, reference and expected
  result, covering every form, `not-found`, `ambiguous`, indented
  declarations, each quote style, modifiers, and eval references.
- `diff.test.ts`: a table of diff text and expected `Changes`: added
  file, deleted file, modification, pure addition, pure deletion, missing
  counts, several hunks, a file with no hunk.
- `touched.test.ts`: input and expected-output pairs for every row of
  the state table, `unlisted`, `problems`, and the two `…Touched` flags.
- `render.test.ts`: the example above, and one case per rule under it.

The command itself is not unit tested. Its evidence is a run on this
pull request and on the diff of closed PR #21.

## Readings fixed while writing the tests

Where the text above allowed more than one reading, the session that
wrote the tests chose one. These are now part of the spec; each is a row
or two in the tests.

- A path with a backslash is refused.
- `script` takes a file, so a directory under `script` is refused.
- A named reference whose file is missing is `missing-file`, not
  `not-found`.
- A line break counts as a character that cannot continue an identifier:
  a declaration may end its line with the name.
- `$` is an identifier character: `const alpha$` does not declare
  `alpha`, and `#$state` can be referenced.
- `implementationTouched` and `validationTouched`: some reference on that
  side is `changed` or `changed-at-or-below`.
- A reference that does not resolve is reported with `ref`, `label` and
  `problem` only.
- `problems[].problem` is one of the three problem words, with no count.
- An `eval` reference is a named reference, at its line in the case file.
- `Row.validated` keeps the list's order.
- In markdown, the other labels follow `validated, unit:`. A reference
  with a problem keeps its side and is not linked. `## Problems` lists
  every problem, whether or not its row is touched. A directory link ends
  with `/`.
- `renderMarkdown` takes its options as a second argument in which `repo`
  and `head` are both optional.

## Left open

The tests accept every reading of these, or leave them out. What the
implementation does today is in brackets; none of it is pinned.

- The `path` of an issue about the document itself, and how deep a path
  goes. [empty for the document; `invariants[0].id` for a row key;
  `invariants[0].validated[1]` for an entry]
- Which occurrence of a duplicate id is reported. [the later one]
- Whether invalid YAML is a `ListError`. [yes, with an empty path]
- `#name`, `path#` and `dir/#name`. [each is an issue]
- A whitespace-only `invariant`. [an issue]
- `review` listed twice. [accepted]
- Whether a directory's `file` keeps its trailing slash, and which form
  `isDirectory` and `list` receive. [kept; asked without the slash first]
- `changedFiles` on an unchanged directory. [an empty list]
- A directory that no longer exists at head. [`missing-file`]
- Text before a test call. [`submit('x')` is not matched; `obj.test('x')`
  is]
- `var`, `enum` and generator functions. [not declarations here]
- Tabs, doubled spaces, `it ('…')`, CRLF line endings. [not tested]
- Title escapes other than an escaped quote. [every `\x` reads as `x`]
- Eval cases in subdirectories of the cases directory. [not searched]
- Diff paths with spaces or non-ASCII characters. [a trailing tab is
  dropped; the command turns git's path quoting off]
- What "sorted" means. [code-unit order]
- `unlisted`, for a changed file named only by an unresolved reference or
  reached only through an `eval` reference. [both count as named]
- The order of `problems`. [list order, implemented before validated]
- The separator before `(file:line)`, and the gap between two touched
  rows. [one space; one blank line]
- The singular in a directory count. [`changed (1 file)`]

## Limits this accepts

- Text matching cannot tell a declaration from identical text at column
  0 inside a comment or a template literal. Usually that reads as
  `ambiguous`. If the real declaration is gone it resolves to the wrong
  line.
- `changed-at-or-below` includes changes after the definition ends,
  because nothing here knows where it ends. It over-reports on purpose
  and never misses a change to the definition's own text.
- A change to code that a listed definition calls does not mark the row.
- A method or a property cannot be referenced; name the declaration that
  contains it.

## Not in this version

- A parser, and exact line ranges for "this change is inside that
  definition". To be built only if over-reporting proves to be a real
  cost in review.
- A CI job that posts the walkthrough on the pull request.
- A command that repairs references after a move or a rename.
- Any check that a listed test exercises the listed code.
- Writing line numbers into any file.

## Open questions for the maintainer

1. Keep `changed-above`, or list every row whose file changed? The
   second is simpler and noisier.
2. Add the pre-commit step, or leave the check to CI?
3. Should `AGENTS.md` and the pull request template name the command?
