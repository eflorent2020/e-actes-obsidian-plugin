# AGENT.md — Fallkasten plugin

Rules for coding agents working in this repository (the Obsidian plugin; vault-wide rules live in the
vault's `AGENTS.md`, two levels up). See `DESIGN.md` for architecture and maintenance rules.

## After completing a task

run npm build, inform user that he can reload the plugin with CTRL+P and "reload app witout saving"

## Using cccc locally

`cccc` is installed locally in this project: `bin/cccc` (prebuilt binary from
[GitHub Releases](https://github.com/moznion/cccc/releases), v1.10.2, `x86_64-unknown-linux-musl`;
`bin/` is git-ignored — reinstall the same way on another machine).

```bash
./bin/cccc src/dates.ts --format table     # per-function cognitive + cyclomatic, human-readable
./bin/cccc src/ --format table             # whole source tree
./bin/cccc src/dates.ts                    # JSON (default), for scripting
```

In the table output, the `Cognitive` column is the value this rule refers to, e.g.:

```
src/dates.ts
  Cognitive  Cyclomatic  Function
          8           9    computeDeadline [function] (L138)   → > 5 : tests required
          4           5    normalizeDate [function] (L22)       → ≤ 5 : tests only if it contains a regex
```
