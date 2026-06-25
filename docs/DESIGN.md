# Design Decisions — @aprimediet/self-taught

## Architecture Overview

```
self-taught/
├── index.ts      # Extension entry point — registers commands, flags, events
├── config.ts     # Configuration resolution (JSON file + flag overrides)
├── lifecycle.ts  # Lifecycle hooks for automatic behavior (session_start + agent_end)
├── project.ts    # Project reader + analyzer (read-only)
├── skillgen.ts   # Skill generator (creates SKILL.md files)
├── memory.ts     # Memory integration (read-only probe + write instructions)
├── agents_md.ts  # AGENTS.md reader + updater
├── detect.ts     # Change detection (hash comparison + snapshot)
├── prompts/
│   └── self-taught.md  # slash-command prompt template
└── docs/
    ├── PRD.md     # Product requirements (human audience)
    └── DESIGN.md  # This file — architecture decisions
```

## Key Design Decisions

### 1. Agent-Driven Workflow (not extension-driven)

The `/self-taught` command does NOT directly generate skills. Instead, it:
1. Analyzes the project synchronously (fast)
2. Determines skill needs synchronously (fast)
3. Sends a **directive message** to the LLM via `pi.sendUserMessage`
4. The LLM (agent) runs the actual generation workflow

This follows the same pattern as `@aprimediet/codewalker`'s `/learn-this` command. The extension
handles detection and orchestration; the agent handles content generation, user interaction, and
file writing.

**Rationale:** The agent is better at:
- Asking interactive questions (goals, placements, confirmations)
- Generating natural language content (skill instructions, descriptions)
- Deciding which tools to call (memory_write, AGENTS.md updates)
- Handling edge cases conversationally

### 2. Shared Marker Convention

Self-taught uses the exact same `readMarker()` + `findProjectRoot()` algorithm as
`@aprimediet/memory/project.ts`. It **never creates** a `.pi/<id>.md` marker — only reads.

### 3. Skill Name Validation

All generated skills follow agentskills.io name rules:
- Lowercase letters, numbers, hyphens only
- No leading/trailing hyphens
- No consecutive hyphens
- Name must match parent directory name
- Description ≤ 1024 characters

### 4. Lifecycle Injection (Auto Mode)

Self-taught hooks into pi's lifecycle events to intelligently decide when to suggest
skill generation — keeping the extension as the detection engine and the LLM as the
decision-maker.

**Registered hooks (via `lifecycle.ts`):**

| Event | Trigger | What Happens |
|-------|---------|-------------|
| `session_start` | First run detection | Suggests `/self-taught` if project never analyzed |
| `agent_end` | After each agent turn | Runs `detectChanges()`; if meaningful changes found, notifies user |

**Key principles:**
- Extension does fast, synchronous detection only
- LLM receives a follow-up directive and decides whether to generate/update skills
- Debounced by change hash — same change won't trigger twice
- Only triggers for meaningful areas (tech-stack, conventions, structure, goals)
- Controlled by `--self-taught-auto` flag (default: `true`)

The `/self-taught` command remains for manual invocation at any time.

### 5. Snapshot-Based Change Detection

Change detection uses SHA-256 hashing of key project files (`package.json`, `AGENTS.md`,
`tsconfig.json`, plus directory listing). Stored in `.pi/self-taught/snapshot.json`.

**No file watchers, no daemon processes.** Detection runs at:
- `session_start` (existing `checkChangesOnStart`)
- `agent_end` (new, via `lifecycle.ts` — only when `--self-taught-auto` is enabled)
- Explicit `/self-taught check` command

### 6. Placement Choice

Users can choose between:
- **Global:** `~/.pi/agent/skills/<name>/SKILL.md` — reusable across all projects
- **Project:** `.pi/skills/<name>/SKILL.md` — auto-discovered by pi after project trust

The `--self-taught-scope` flag can override: `global`, `project`, or `ask` (default).

### 7. AGENTS.md Integration

Uses marker comments for idempotent updates:
```markdown
<!-- self-taught: skills-table -->
...
<!-- /self-taught: skills-table -->
```
This prevents duplicate entries on repeated runs.

### 8. Memory Integration

Self-taught does NOT write directly to memory's storage. Instead, it includes instructions
in the directive message for the agent to call `memory_write` as a tool. This follows
the principle that only the memory extension manages memory files.

## Change-Driven Update Flow

### Manual Flow (`/self-taught`)
1. `session_start` → `detectChanges()` → notification if changed
2. `/self-taught` → analyze → `detectChanges()` → decide if update needed
3. `/self-taught update` → force regenerate (with user confirmation)
4. Changes detected → diff old spec vs new → update SKILL.md + AGENTS.md + memory

### Auto Flow (lifecycle hooks, `--self-taught-auto`)
1. `session_start` → if no snapshot exists, suggest `/self-taught` to user
2. Agent works through user prompts (may modify project files)
3. `agent_end` → `detectChanges()` → if meaningful change found → queue follow-up directive to LLM
4. LLM receives directive and contextually decides whether to run the skill update workflow
5. Changes detected → diff old spec vs new → update SKILL.md + AGENTS.md + memory

The auto flow never forces an action — it always works through LLM-level intelligence,
keeping the agent in control of when and how to update skills.

## Config File (~/.pi/agent/self-taught.json)

Self-taught supports user configuration via a JSON file at `~/.pi/agent/self-taught.json`,
following the same pattern as `@aprimediet/memory`.

### Precedence

```
bundled default → ~/.pi/agent/self-taught.json → CLI flags
```

Config is re-read on every call, so edits apply without reload.

### Fields

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `enabled` | boolean | `true` | Master switch (mirrors `--self-taught-disabled`) |
| `auto` | boolean | `true` | Lifecycle auto mode (mirrors `--self-taught-auto`) |
| `scope` | string | `"ask"` | Default placement: `"global"`, `"project"`, or `"ask"` (mirrors `--self-taught-scope`) |
| `model` | string | `""` | Preferred model for skill generation tasks (e.g. `"claude-sonnet-4"`). When set, the directive includes a **Model Preference** section recommending this model |

### Example

```json
{
  "enabled": true,
  "auto": true,
  "scope": "global",
  "model": "claude-sonnet-4"
}
```

### Model Usage

When `model` is configured (via config file or `--self-taught-model` flag):
- The directive message sent to the LLM includes a `## Model Preference` section
- The LLM is told to use this model if available and suggest the user switch if different
- This keeps the model recommendation visible but non-enforcing

## Companion Extension Compatibility

| Extension | Interaction |
|-----------|-------------|
| `@aprimediet/memory` | Reads shared marker, probes memory dir, tells agent to call `memory_write` |
| `@aprimediet/minion` | Reads task board for context (future) |
| `@aprimediet/codewalker` | Could read /learn-this output from memory for richer project context |
