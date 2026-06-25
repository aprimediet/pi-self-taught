/**
 * @aprimediet/self-taught
 *
 * Self-learning skill generator for the pi coding agent.
 * Reads the current project, generates agentskills.io-compatible skills,
 * and keeps them updated across sessions.
 */

import type { ExtensionAPI, ExtensionContext, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { getAgentDir, CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import * as fs from "node:fs";
import * as path from "node:path";
import { analyzeProject, type ProjectProfile } from "./project.ts";
import { probeMemoryCompatibility, type MemoryCompat } from "./memory.ts";
import {
	determineSkillNeeds,
	generateSkillFile,
	updateSkillFile,
	resolvePlacementDir,
	type SkillSpec,
	type SkillGenerationResult,
} from "./skillgen.ts";
import { readAGENTS, ensureSkillInAGENTS, removeSkillFromAGENTS } from "./agents_md.ts";
import { detectChanges, saveSnapshot, loadSnapshot, type ChangeDelta } from "./detect.ts";
import { setupLifecycleHooks, updateLifecycleFlags } from "./lifecycle.ts";
import { type SelfTaughtConfig, resolveConfig, setFlagOverrides, globalConfigFile, ensureGlobalConfig } from "./config.ts";

// ─── Config state ─────────────────────────────────────────────────────────────

let _config: SelfTaughtConfig;

function reloadConfig(pi: ExtensionAPI): void {
	// Push flag values as overrides before resolving
	setFlagOverrides({
		disabled: pi.getFlag("self-taught-disabled") === true,
		scope: (() => {
			const raw = pi.getFlag("self-taught-scope") as string | undefined;
			if (raw === "global" || raw === "project" || raw === "ask") return raw;
			return undefined;
		})(),
		auto: pi.getFlag("self-taught-auto") !== false,
		model: pi.getFlag("self-taught-model") as string | undefined,
	});

	_config = resolveConfig();
	updateLifecycleFlags(_config.auto);
}

// ─── Helper: find project root (read-only, no marker write) ──────────────────

function findProjectRoot(cwd: string): string {
	let dir = cwd;
	for (;;) {
		if (fs.existsSync(path.join(dir, CONFIG_DIR_NAME)) || fs.existsSync(path.join(dir, ".git"))) {
			return dir;
		}
		const parent = path.dirname(dir);
		if (parent === dir) return cwd;
		dir = parent;
	}
}

// ─── Directive builder ───────────────────────────────────────────────────────

function buildDirective(
	profile: ProjectProfile,
	compat: MemoryCompat,
	delta: ChangeDelta,
	skills: SkillSpec[],
): string {
	const lines: string[] = [
		"Run the self-taught skill generation workflow on the current project now.",
		"Complete every step below in order.",
		"",
		"## Project Analysis",
		`- Name: ${profile.projectName}`,
		`- Primary: ${profile.techStack.primary.join(", ") || "(none)"}`,
		`- Frameworks: ${profile.techStack.frameworks.join(", ") || "(none)"}`,
		`- Infrastructure: ${profile.techStack.infrastructure.join(", ") || "(none)"}`,
		`- Package manager: ${profile.techStack.packageManagers.join(", ") || "(none)"}`,
		`- Conventions found in: ${profile.conventions.join(", ") || "(none)"}`,
		`- Goals: ${profile.goals.length > 0 ? "found" : "not found (may ask user)"}`,
		`- Entry points: ${profile.structure.entryPoints.join(", ") || "(none)"}`,
		"",
		`## Memory Integration`,
		`- Memory: ${compat.memoryActive ? `active (${compat.memoryEntries} entries, id: ${compat.projectId})` : "not detected"}`,
		"",
		`## Change Detection`,
		`- Changes: ${delta.hasChanges ? `YES — ${delta.changedAreas.join(", ")}` : "NO"}`,
		delta.hasChanges ? `- Details: ${delta.details}` : "- Skills are up to date.",
		"",
		`## Skills to Generate (${skills.length})`,
	];

	for (const s of skills) {
		lines.push(`- ${s.name}: ${s.description}`);
	}

	// Preferred model (from config / flag)
	const preferredModel = _config?.model?.trim();
	if (preferredModel) {
		lines.push("", "## Model Preference");
		lines.push("");
		lines.push(`Use the following model for this task if available: **${preferredModel}**.`);
		lines.push("If the current model differs, consider suggesting the user switch to the preferred model.");
	}

	lines.push(
		"",
		"## Workflow Steps",
		"",
		"1. If goals are missing, ask the user one question at a time:",
		"   - 'What problem does this project solve?'",
		"   - Wait for answer before asking next.",
		"2. For each skill to generate:",
		"   a. Ask the user for placement: global (~/.pi/agent/skills/) or project (.pi/skills/)",
		"   b. Generate the SKILL.md file following agentskills.io spec",
		"   c. Validate name (lowercase-hyphens) and description (≤1024 chars)",
		"3. Update the project's AGENTS.md with a skills table",
		"4. If memory is active, call memory_write to save skill metadata:",
		'   - type: "fact", scope: "project", tags: ["self-taught", "skill", "<name>"]',
		"   - text: summary of what was generated",
		"5. Save the project profile snapshot for change detection",
		"",
		"## Constraints",
		"- Do NOT create or modify .pi/<id>.md marker files",
		"- Do NOT auto-generate without user confirmation for each skill",
		"- Skill name must match its parent directory (agentskills.io rule)",
		"- Description must be ≤ 1024 characters",
	);

	return lines.join("\n");
}

// ─── Session_start change check ──────────────────────────────────────────────

function checkChangesOnStart(root: string, ctx: ExtensionContext): void {
	if (!_config?.enabled) return;
	try {
		const delta = detectChanges(root);
		if (delta.hasChanges) {
			// Skip "initial" — lifecycle hooks handle first-run suggestion more gracefully
			if (delta.changedAreas.length === 1 && delta.changedAreas[0] === "initial") return;

			const msg = `self-taught: project changes detected (${delta.changedAreas.join(", ")}). Run /self-taught update to refresh skills.`;
			if (ctx.hasUI) ctx.ui.notify(msg, "info");
		}
	} catch {
		// non-fatal
	}
}

// ─── Extension entry point ───────────────────────────────────────────────────

export default function selfTaughtExtension(pi: ExtensionAPI): void {
	// ── Flags ──────────────────────────────────────────────────────────────

	pi.registerFlag("self-taught-disabled", {
		description: "Disable self-taught extension",
		type: "boolean",
		default: false,
	});

	pi.registerFlag("self-taught-scope", {
		description: "Default skill placement scope (global|project|ask)",
		type: "string",
		default: "ask",
	});

	pi.registerFlag("self-taught-auto", {
		description: "Enable automatic lifecycle-based skill generation suggestions on session_start and agent_end",
		type: "boolean",
		default: true,
	});

	pi.registerFlag("self-taught-model", {
		description: "Preferred model for skill generation (e.g. claude-sonnet-4). Set in ~/.pi/agent/self-taught.json for persistence.",
		type: "string",
		default: "",
	});

	// ── Ensure global config file exists (copies bundled config on first install) ──
	const globalCfgPath = ensureGlobalConfig();

	reloadConfig(pi);

	// ── Lifecycle hooks ─────────────────────────────────────────────────────
	setupLifecycleHooks(pi, _config.auto);

	// ── Session events ─────────────────────────────────────────────────────

	pi.on("session_start", async (_event, ctx) => {
		reloadConfig(pi);
		if (!_config.enabled) return;
		checkChangesOnStart(ctx.cwd, ctx);
	});

	pi.on("session_shutdown", async (_event, ctx) => {
		if (!_config?.enabled) return;
		try {
			const root = findProjectRoot(ctx.cwd);
			const profile = analyzeProject(root);
			saveSnapshot(root, profile, {});
		} catch {
			// non-fatal
		}
	});

	// ── /self-taught (main command with subcommands) ───────────────────────

	pi.registerCommand("self-taught", {
		description: "Analyze project and generate/update project-specific skills. Subcommands: status, check, update, forget <name>. Config: ~/.pi/agent/self-taught.json",
		handler: async (args, ctx: ExtensionCommandContext) => {
			reloadConfig(pi);
			if (!_config.enabled) {
				if (ctx.hasUI) ctx.ui.notify("self-taught: disabled via --self-taught-disabled or config", "warning");
				return;
			}

			const tokens = (args ?? "").trim().split(/\s+/).filter(Boolean);
			const sub = tokens[0]?.toLowerCase();

			// ── No subcommand: run the full workflow ────────────────────────
			if (!sub) {
				const root = findProjectRoot(ctx.cwd);
				const compat = probeMemoryCompatibility(ctx.cwd);

				if (ctx.hasUI) {
					ctx.ui.notify(
						[
							"self-taught: starting project analysis",
							`  memory: ${compat.memoryActive ? `active (${compat.memoryEntries} entries)` : "not detected"}`,
						].join("\n"),
						"info",
					);
				}

				const profile = analyzeProject(root);
				const delta = detectChanges(root);
				const skills = determineSkillNeeds(profile);

				if (skills.length === 0) {
					if (ctx.hasUI) ctx.ui.notify("self-taught: no skill generation needs detected for this project.", "info");
					return;
				}

				const directive = buildDirective(profile, compat, delta, skills);
				pi.sendUserMessage(directive, { deliverAs: "followUp" });
				return;
			}

			// ── /self-taught check ──────────────────────────────────────────
			if (sub === "check") {
				const root = findProjectRoot(ctx.cwd);
				const delta = detectChanges(root);

				if (ctx.hasUI) {
					if (delta.hasChanges) {
						ctx.ui.notify(`🟡 Changes detected in: ${delta.changedAreas.join(", ")}`, "warning");
					} else {
						ctx.ui.notify("🟢 No changes detected since last analysis.", "info");
					}
				}
				return;
			}

			// ── /self-taught status ─────────────────────────────────────────
			if (sub === "status") {
				const root = findProjectRoot(ctx.cwd);
				const profile = analyzeProject(root);
				const compat = probeMemoryCompatibility(ctx.cwd);
				const snapshot = loadSnapshot(root);

				const lines: string[] = [
					"── self-taught status ──",
					`Project: ${profile.projectName}`,
					`Tech stack: ${profile.techStack.primary.join(", ") || "(none)"}`,
					`Frameworks: ${profile.techStack.frameworks.join(", ") || "(none)"}`,
					`Infra: ${profile.techStack.infrastructure.join(", ") || "(none)"}`,
					`Package manager: ${profile.techStack.packageManagers.join(", ") || "(none)"}`,
					`Conventions: ${profile.conventions.join(", ") || "(none)"}`,
					`Goals: ${profile.goals.length > 0 ? `${profile.goals.length} found` : "not found"}`,
					`Entry points: ${profile.structure.entryPoints.join(", ") || "(none)"}`,
					"",
					`Memory: ${compat.memoryActive ? `active (${compat.memoryEntries} entries, id: ${compat.projectId})` : "not detected"}`,
					`Generated skills: ${profile.generatedSkills.length > 0 ? profile.generatedSkills.join(", ") : "none"}`,
					`Last analysis: ${snapshot?.lastAnalysis ?? "never"}`,
				];

				if (ctx.hasUI) ctx.ui.notify(lines.join("\n"), "info");
				return;
			}

			// ── /self-taught update ─────────────────────────────────────────
			if (sub === "update") {
				const root = findProjectRoot(ctx.cwd);
				const compat = probeMemoryCompatibility(ctx.cwd);

				if (ctx.hasUI) {
					const ok = await ctx.ui.confirm(
						"self-taught: regenerate all skills?",
						"This will overwrite existing generated skills. Continue?",
					);
					if (!ok) {
						ctx.ui.notify("self-taught: update cancelled.", "info");
						return;
					}
				}

				const profile = analyzeProject(root);
				const skills = determineSkillNeeds(profile);
				if (skills.length === 0) {
					if (ctx.hasUI) ctx.ui.notify("self-taught: no skill generation needs detected.", "info");
					return;
				}

				const directive = [
					"Force re-generate all project skills now (the user confirmed overwrite).",
					"",
					buildDirective(profile, compat, { hasChanges: true, changedAreas: ["force"], details: "forced update" }, skills),
				].join("\n");

				pi.sendUserMessage(directive, { deliverAs: "followUp" });
				return;
			}

			// ── /self-taught forget <skill-name> ────────────────────────────
			if (sub === "forget") {
				const skillName = tokens.slice(1).join(" ");
				if (!skillName) {
					if (ctx.hasUI) ctx.ui.notify("Usage: /self-taught forget <skill-name>", "error");
					return;
				}

				const root = findProjectRoot(ctx.cwd);

				const locations = [
					path.join(getAgentDir(), "skills", skillName, "SKILL.md"),
					path.join(root, ".pi", "skills", skillName, "SKILL.md"),
					path.join(root, ".agents", "skills", skillName, "SKILL.md"),
				];

				let found = false;
				for (const loc of locations) {
					if (fs.existsSync(loc)) {
						if (ctx.hasUI) {
							const ok = await ctx.ui.confirm("Delete skill?", `Delete ${loc}?`);
							if (!ok) {
								ctx.ui.notify("self-taught: forget cancelled.", "info");
								return;
							}
						}
						try {
							fs.rmSync(loc);
							const parentDir = path.dirname(loc);
							if (fs.existsSync(parentDir) && fs.readdirSync(parentDir).length === 0) {
								fs.rmdirSync(parentDir);
							}
							found = true;
						} catch (e) {
							const msg = e instanceof Error ? e.message : String(e);
							if (ctx.hasUI) ctx.ui.notify(`Failed to delete: ${msg}`, "error");
							return;
						}
					}
				}

				if (!found) {
					if (ctx.hasUI) ctx.ui.notify(`Skill "${skillName}" not found.`, "error");
					return;
				}

				const agentsPath = path.join(root, "AGENTS.md");
				if (fs.existsSync(agentsPath)) {
					removeSkillFromAGENTS(agentsPath, skillName);
				}

				if (ctx.hasUI) ctx.ui.notify(`Removed skill "${skillName}".`, "info");
				return;
			}

			// ── Unknown subcommand ──────────────────────────────────────────
			if (ctx.hasUI) {
				ctx.ui.notify(
					`Unknown subcommand "${sub}". Usage: /self-taught [status|check|update|forget <name>]`,
					"error",
				);
			}
		},
	});
}
