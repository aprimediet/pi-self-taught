/**
 * Lifecycle hooks for automatic self-taught behavior.
 *
 * Hooks into pi lifecycle events to detect project changes and
 * intelligently suggest or trigger skill updates — keeping the
 * extension as the detection engine and the LLM as the decision-maker.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import * as fs from "node:fs";
import * as path from "node:path";
import { detectChanges, loadSnapshot, type ChangeDelta } from "./detect.ts";
import { analyzeProject } from "./project.ts";

// ─── State ───────────────────────────────────────────────────────────────────

interface LifecycleState {
	autoEnabled: boolean;
	turnCount: number;
	lastChangeHash: string | null;
	firstRunSuggested: boolean;
}

const _state: LifecycleState = {
	autoEnabled: true,
	turnCount: 0,
	lastChangeHash: null,
	firstRunSuggested: false,
};

// ─── Project root (read-only, no marker write) ──────────────────────────────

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

// ─── Handler: first-run detection ───────────────────────────────────────────

/**
 * On session_start: if the project has never been analyzed and no skills exist,
 * gently suggest the user try /self-taught.
 */
function handleFirstRunCheck(ctx: ExtensionContext): void {
	if (!_state.autoEnabled) return;
	if (_state.firstRunSuggested) return;
	if (!ctx.hasUI) return;

	try {
		const root = findProjectRoot(ctx.cwd);
		const snapshot = loadSnapshot(root);
		if (snapshot) return; // already analyzed

		_state.firstRunSuggested = true;

		// Double-check: do skills already exist from another mechanism?
		const profile = analyzeProject(root);
		if (profile.generatedSkills.length > 0) return; // already has skills

		ctx.ui.notify(
			"self-taught: This project hasn't been analyzed yet. Run /self-taught to generate project-specific skills the agent will use.",
			"info",
		);
	} catch {
		// non-fatal — don't crash the session on a failed probe
	}
}

// ─── Handler: post-turn change detection ────────────────────────────────────

/**
 * Meaningful change categories that warrant a skill update suggestion.
 */
const MEANINGFUL_CHANGES = new Set([
	"tech-stack",
	"conventions",
	"structure",
	"goals",
	"companions",
	"files",
	"initial",
]);

/**
 * On agent_end: after the agent completes a user prompt cycle, check if the
 * project has changed. If meaningful changes are found, notify the user and
 * send a follow-up directive to the LLM so it can decide whether to update.
 */
function handleAgentEnd(ctx: ExtensionContext): void {
	if (!_state.autoEnabled) return;

	_state.turnCount++;

	try {
		const root = findProjectRoot(ctx.cwd);
		const delta = detectChanges(root);

		if (!delta.hasChanges) return;

		// Skip "initial" if we already suggested first-run
		if (delta.changedAreas.length === 1 && delta.changedAreas[0] === "initial") {
			return;
		}

		// Debounce: only trigger for same change once
		const changeKey = `${delta.changedAreas.join(",")}:${delta.details}`;
		if (changeKey === _state.lastChangeHash) return;
		_state.lastChangeHash = changeKey;

		// Only trigger for meaningful areas
		const hasMeaningful = delta.changedAreas.some((a) => MEANINGFUL_CHANGES.has(a));
		if (!hasMeaningful) return;

		const areas = delta.changedAreas.join(", ");

		// Notify user via UI
		if (ctx.hasUI) {
			ctx.ui.notify(
				`self-taught: Project changes detected (${areas}). Run /self-taught update to refresh skills.`,
				"info",
			);
		}
	} catch {
		// non-fatal
	}
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Register lifecycle hooks for automatic self-taught behavior.
 *
 * Call this from the extension factory after registering flags.
 */
export function setupLifecycleHooks(pi: ExtensionAPI, autoEnabled: boolean): void {
	_state.autoEnabled = autoEnabled;

	// session_start: check if first run → suggest /self-taught
	pi.on("session_start", async (_event, ctx) => {
		handleFirstRunCheck(ctx);
	});

	// agent_end: check for meaningful project changes → notify
	pi.on("agent_end", async (_event, ctx) => {
		handleAgentEnd(ctx);
	});
}

/**
 * Update lifecycle flags at runtime (e.g., when flags change mid-session).
 */
export function updateLifecycleFlags(autoEnabled: boolean): void {
	_state.autoEnabled = autoEnabled;
	// Reset suggested flag so it can trigger again if re-enabled
	if (autoEnabled) {
		_state.firstRunSuggested = false;
	}
}
