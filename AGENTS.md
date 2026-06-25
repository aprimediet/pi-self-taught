# AGENTS.md — @aprimediet/self-taught

Guide for coding agents working in this repository. Product context (goals, users, features, success metrics): see [docs/PRD.md](docs/PRD.md).

## Summary

A pi coding agent extension that analyzes the current project and generates agentskills.io-compatible skill files, keeping them updated across sessions using snapshot-based change detection.

## Tech Stack

- **Language:** TypeScript with ESM (`"type": "module"`)
- **Frameworks:** None (pure TypeScript extension)
- **Infrastructure:** `@earendil-works/pi-coding-agent` (peer dependency), npm ecosystem
- **Package Manager:** npm

## Project Structure

```
self-taught/
├── index.ts       # Extension entry — registers commands, flags, session events
├── config.ts      # Configuration resolution (JSON file + flag overrides)
├── lifecycle.ts   # Lifecycle hooks for auto mode (session_start + agent_end)
├── project.ts     # Project reader + analyzer (read-only)
├── skillgen.ts    # Skill generator (creates SKILL.md files)
├── memory.ts      # Memory integration (read-only probe + agent write instructions)
├── agents_md.ts   # AGENTS.md reader + updater (marker-comment based)
├── detect.ts      # Change detection (SHA-256 snapshot hashing)
├── docs/
│   └── DESIGN.md  # Architecture decisions
│   └── PRD.md     # Product requirements (human audience)
├── prompts/
│   └── self-taught.md  # Slash-command prompt template
└── .pi/
    └── self-taught-25c5239f.md  # Shared project marker (never created by self-taught)
```

**Key entry points:**
- `index.ts` — registers `/self-taught` command and subcommands; sets up lifecycle hooks
- `config.ts` — `resolveConfig()`, `setFlagOverrides()`, `SelfTaughtConfig` — config resolution from `~/.pi/agent/self-taught.json` + flag overrides
- `lifecycle.ts` — `setupLifecycleHooks()`, `updateLifecycleFlags()` — hooks into session_start and agent_end for auto suggestions
- `project.ts` — `analyzeProject()` — reads project and builds a `ProjectProfile`
- `skillgen.ts` — `generateSkillFile()`, `updateSkillFile()`, `resolvePlacementDir()` — creates SKILL.md files
- `detect.ts` — `detectChanges()`, `saveSnapshot()`, `loadSnapshot()` — change detection via hashing
- `agents_md.ts` — `readAGENTS()`, `ensureSkillInAGENTS()`, `removeSkillFromAGENTS()` — idempotent AGENTS.md updates

## Commands

- **Setup:** `npm install` (installs peer dependency `@earendil-works/pi-coding-agent`)
- **Build:** None (loaded directly by pi runtime via `pi -e ./extensions/self-taught/index.ts`)
- **Test:** None configured yet
- **Run:** `pi -e ./extensions/self-taught/index.ts` then `/self-taught`
- **Lint:** Not configured

## Conventions

- **Code style:** TypeScript with explicit types, JSDoc for public module exports
- **Naming:** camelCase for variables/functions, PascalCase for types, kebab-case for filenames
- **Pattern:** Agent-driven workflow — extension analyzes synchronously, sends directive message to LLM for content generation and user interaction
- **Idempotent updates:** All AGENTS.md modifications use marker comments (`<!-- self-taught: skills-table -->` / `<!-- /self-taught: skills-table -->`)
- **Read-only principle:** Self-taught never writes to `.pi/<id>.md` marker files; only reads the shared marker for project id
- **Snapshot storage:** `.pi/self-taught/snapshot.json` (never committed)

## Boundaries (technical)

- **Do NOT modify** `.pi/<id>.md` marker files (self-taught is read-only on markers)
- **Do NOT write directly** to `~/.pi/projects/<id>/memory/` — use `memory_write` tool instead
- **Do NOT overwrite** `package.json` — it's the single source of truth for project identity
- **Generated files:** SKILL.md files at `~/.pi/agent/skills/<name>/` or `.pi/skills/<name>/`; snapshot at `.pi/self-taught/snapshot.json` — safe to delete, regenerated on next run
- **AGENTS.md marker blocks:** Only edit content between `<!-- self-taught: skills-table -->` and `<!-- /self-taught: skills-table -->`

## Known Issues & Gotchas

- No test framework or test directory configured — all code is untested
- No `tsconfig.json` at project root (TypeScript config inherited from pi runtime)
- No npm scripts defined (no build/test/dev commands)
- No `dependencies` section in `package.json` — only `peerDependencies` (expected for pi extensions)
- Fresh repository — 0 commits, no release history

## Companion Extensions

- **minion:** Active (project `self-taught-25c5239f`, 0 open tasks). Check the kanban board at `~/.pi/projects/self-taught-25c5239f/tasks/` before starting work.
- **memory:** Active (0 entries). Use `memory_write` with `scope: "project"`, `type: "fact"`, `tags: ["self-taught"]` to store durable context. Index at `~/.pi/projects/self-taught-25c5239f/memory/MEMORY.md`.
- **codewalker:** Available. Run `/learn-this` for full project intelligence.

## Current Focus

Initial development — establishing the core analysis + skill generation pipeline. No releases yet.
