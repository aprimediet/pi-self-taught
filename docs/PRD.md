# Product Requirements Document: @aprimediet/self-taught

**Version:** 1.0
**Date:** 2026-06-25
**Status:** Draft

## Overview

Self-taught is a pi coding agent extension that reads your project, automatically generates agentskills.io-compatible skill files, and keeps them updated as your project evolves — turning your project's own structure and conventions into reusable AI skills.

## Problem Statement

Developers using the pi coding agent must manually write and maintain SKILL.md files for project-specific knowledge (code conventions, architecture patterns, testing habits). This is tedious and gets stale fast. Self-taught solves this by analyzing the project on the fly and generating accurate, up-to-date skills the agent can use — with zero manual effort after the initial setup.

## Goals

- Automatically analyze a project's tech stack, conventions, structure, and goals
- Generate valid agentskills.io SKILL.md files based on that analysis
- Detect project changes and update generated skills accordingly
- Integrate with `@aprimediet/memory` for skill metadata persistence across sessions
- Update the project's AGENTS.md with a table of generated skills
- Let users choose between global and project-local skill placement
- Follow the agent-driven workflow pattern (extension detects & orchestrates; agent generates content & interacts with user)

## Non-Goals

- Creating or modifying `.pi/<id>.md` marker files (read-only on shared markers)
- Directly writing to memory storage (delegates to the agent calling `memory_write`)
- Running file watchers or daemon processes (snapshot-based change detection only)
- Auto-generating skills without user confirmation for each skill
- Supporting non-agentskills.io skill formats
- Replacing human-written skill files

## Target Users

- **Pi coding agent users** who want their agent to automatically understand project-specific conventions and patterns
- **Teams** that need consistent coding standards enforced via agent skills
- **Developers** working across multiple projects who want per-project agent intelligence without manual setup

## Key Features

### Project Intelligence
Analyzes the project's tech stack, file structure, conventions, and goals using the same detection engine as `@aprimediet/codewalker`'s `/learn-this`. No configuration files needed — just point it at any project.

### Skill Generation
Determines which skills would be useful for the project (e.g., code style, testing patterns, architecture conventions) and generates valid agentskills.io-format SKILL.md files. Each skill follows the specification: lowercase-hyphenated names, ≤1024 char descriptions, proper frontmatter.

### Change-Driven Updates
Uses SHA-256 snapshot hashing to detect when key project files (`package.json`, `AGENTS.md`, `tsconfig.json`) change. Notifies the user and offers to refresh skills. No watchers, no background processes.

### Placement Choice
Users choose per-skill whether to save globally (`~/.pi/agent/skills/`) — available in every project — or project-locally (`.pi/skills/`) — scoped to the current workspace. The `--self-taught-scope` flag sets a default.

### AGENTS.md Integration
Automatically inserts a generated-skills table into `AGENTS.md` using marker comments (`<!-- self-taught: skills-table -->`), making it idempotent — no duplicate entries on repeated runs.

### Companion Extension Compatibility
Works with `@aprimediet/memory` for durable skill metadata storage, `@aprimediet/minion` for task board context, and `@aprimediet/codewalker` for richer project intelligence input.

## Success Metrics

- **Zero-touch onboarding:** a new project generates useful skills on the first `/self-taught` run
- **Staleness prevention:** project changes are detected within one session start
- **Valid output:** all generated SKILL.md files pass agentskills.io spec validation (name format, description length, valid frontmatter)
- **Idempotent updates:** repeated `/self-taught` runs produce no duplicates in AGENTS.md

## Scope & Boundaries

- **In scope:** TypeScript/JavaScript projects; pi-coding-agent projects; any directory with a recognizable tech stack
- **Out of scope:** Non-Node.js ecosystems (Python, Go, Rust, etc.) in the current version
- **Storage:** Uses the shared `.pi/<project-id>.md` marker system — never creates its own marker
- **Audit trail:** Stores snapshots in `.pi/self-taught/snapshot.json`
- **Extension lifecycle:** Disabled via `--self-taught-disabled`; scope default via `--self-taught-scope`

## Open Questions

- Should self-taught support non-Node.js projects in future versions?
- Should generated skills include a confidence/quality score?
- Should there be a way to mark certain conventions as "do not generate" for a given project?
