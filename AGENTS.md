# AGENTS.md

Guidance for coding agents working in this repo.

## What this is

`vault-extractor` is a small Node.js CLI, `combine-md`, that combines the markdown notes in chosen Obsidian vault folders into one file per folder, so NotebookLM can ingest them. Plain ESM JavaScript, no build step, no network, no database.

## Commands

```bash
pnpm install                # pnpm only (packageManager pinned); never commit a package-lock.json
pnpm test                   # jest 30 via --experimental-vm-modules (ESM); run from the repo root
pnpm lint                   # eslint 10, flat config in eslint.config.js
pnpm lint:fix
node src/index.js --help    # run the CLI from source (same as the `combine-md` bin)
node src/index.js --init-config /tmp/x/config.json
node src/index.js -c <config.json> [-l <log file>]
```

Node ≥ 20.19 (`package.json` engines; yargs 18 needs it at runtime). Tests take under a second.

## Layout

| File | Job |
|---|---|
| `src/index.js` | CLI entry (yargs): `--config/-c`, `--log/-l`, `--init-config <path>`. Errors → `Error: <msg>` on stderr, exit 1. |
| `src/config.js` | `initConfig` (template, refuses to overwrite) and `loadConfig` (validates `vault`/`folders`/`output`, resolves paths against cwd, requires vault dir, creates output dir). |
| `src/processor.js` | `processVault`: collect `.md` files per folder (recursive, name-sorted), stream each into `<output>/<folder path segments joined by " - ">.md` under a `# <path relative to folder>` heading, keep/validate YAML frontmatter (`splitFrontmatter`, LF + CRLF), progress bar, summary log. |
| `src/logger.js` | Timestamped `INFO`→stdout, `WARN`/`ERROR`→stderr, optional append-mode log file. |
| `tests/` | Jest tests: fixture-vault integration (`tests/fixtures/`, output gitignored) and temp-dir tests for naming and line endings. |

## Conventions

- ESM only (`"type": "module"`), imports include the `.js` extension. js-yaml 5 has no default export: `import { load } from 'js-yaml'`.
- Prettier: single quotes, semicolons, 2 spaces, width 100, trailing commas es5. ESLint forbids `console.log` (use the logger; `console.warn/error` allowed) and unused vars unless prefixed `_`.
- `processVault(configPath, logger)` takes the logger as a parameter so tests can pass a mock.
- Keep the README in sync when CLI options or output naming change. Don't run Prettier on `README.md`: it rewrites the `---` frontmatter in the examples.
- Rethrown errors carry `{ cause: error }` (ESLint `preserve-caught-error`).

## Behaviors worth knowing (observed)

- Output name = every folder path segment joined with ` - ` (`PARA/2 Areas` → `PARA - 2 Areas.md`). Two folders mapping to the same name (compared case-insensitively) abort the run; the same folder listed twice is fine.
- Frontmatter (`---` … `---`, LF or CRLF, closing line may be at EOF) is copied verbatim right under the note's `# <relative path>` heading; line endings inside notes are not normalized.
- Invalid frontmatter (non-object YAML, unparseable `date`) is a WARN; the content is still written verbatim. An empty block is fine.
- A missing folder is a WARN and still counted in "Total folders processed"; only zero `.md` files overall is an error.
- A file under two configured folders (`A` and `A/B`) is written only to the last one's output.

## Safety

- **`config.json` in the repo root is the owner's personal runtime config**: it points at a real Obsidian vault and writes to the Desktop. Never run the CLI with it, edit it, or commit it. `*config*.json` is gitignored; `tests/fixtures/test-config.json` is the tracked exception.
- For manual runs use a scratch vault and output dir (or the verify skill below), never real user folders.

## End-to-end verification

A local-only skill, `verify-vault-extractor`, may exist at `.agents/skills/verify-vault-extractor/` (Claude Code via the `.claude/skills/` symlink). It runs the CLI from source in a sandboxed run dir under `.verify/` and refuses paths outside it:

```bash
cd .agents/skills/verify-vault-extractor
bash scripts/up.sh && bash scripts/doctor.sh && bash scenarios/smoke.sh; bash scripts/down.sh
```

Feature recipes: `.agents/skills/verify-vault-extractor/features/README.md`. If the directory is absent, use `pnpm test` plus a manual scratch-dir run.
