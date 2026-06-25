/**
 * Configuration resolution for @aprimediet/self-taught.
 *
 * Precedence (re-read every call, so edits apply with no reload):
 *   bundled default → ~/.pi/agent/self-taught.json → flags.
 *
 * On first run (no user config file), the bundled config is copied to
 * ~/.pi/agent/self-taught.json so the user has a file to edit.
 *
 * Follows the same pattern as @aprimediet/memory/config.ts.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { getAgentDir } from "@earendil-works/pi-coding-agent";

// ─── Bundled config location ─────────────────────────────────────────────────

const HERE =
	typeof import.meta.dirname === "string"
		? import.meta.dirname
		: path.dirname(fileURLToPath(import.meta.url));

const BUNDLED_CONFIG_FILE = path.join(HERE, "self-taught.json");

export function bundledConfigFile(): string {
	return BUNDLED_CONFIG_FILE;
}

export function globalConfigFile(): string {
	return path.join(getAgentDir(), "self-taught.json");
}

// ─── Types ───────────────────────────────────────────────────────────────────

export interface SelfTaughtConfig {
	/** Enable the extension (default: true). Mirrors --self-taught-disabled. */
	enabled: boolean;
	/** Enable lifecycle auto mode (default: true). Mirrors --self-taught-auto. */
	auto: boolean;
	/** Default skill placement scope (default: "ask"). Mirrors --self-taught-scope. */
	scope: "global" | "project" | "ask";
	/** Preferred model for skill generation tasks (default: "" = default pi model). */
	model: string;
}

// ─── Defaults ────────────────────────────────────────────────────────────────

const DEFAULT_CONFIG: SelfTaughtConfig = {
	enabled: true,
	auto: true,
	scope: "ask",
	model: "",
};

// ─── Flag overrides ─────────────────────────────────────────────────────────

interface FlagOverrides {
	disabled?: boolean;
	auto?: boolean;
	scope?: "global" | "project" | "ask";
	model?: string;
}

let _flagOverrides: FlagOverrides = {};

export function setFlagOverrides(overrides: FlagOverrides): void {
	_flagOverrides = {
		disabled: overrides.disabled,
		auto: overrides.auto,
		scope: overrides.scope,
		model: overrides.model?.trim() ? overrides.model.trim() : undefined,
	};
}

// ─── Config merge ───────────────────────────────────────────────────────────

function readPartial(file: string): Partial<SelfTaughtConfig> {
	try {
		return JSON.parse(fs.readFileSync(file, "utf-8")) as Partial<SelfTaughtConfig>;
	} catch {
		return {};
	}
}

function merge(base: SelfTaughtConfig, over: Partial<SelfTaughtConfig>): SelfTaughtConfig {
	return {
		enabled: over.enabled ?? base.enabled,
		auto: over.auto ?? base.auto,
		scope: over.scope ?? base.scope,
		model: over.model ?? base.model,
	};
}

// ─── First-run config copy ───────────────────────────────────────────────────

/**
 * Ensure the global config file exists at ~/.pi/agent/self-taught.json.
 *
 * On first install (or after a clean global dir), copies the bundled config
 * to the user-writable global location so the user has a file to edit.
 *
 * Never overwrites an existing config file.
 *
 * Returns the path to the global config file (always, even if not created).
 */
export function ensureGlobalConfig(): string {
	const globalFile = globalConfigFile();

	// Already exists — never overwrite user data
	if (fs.existsSync(globalFile)) return globalFile;

	// Ensure the agent dir exists (it usually does, but be safe)
	const agentDir = getAgentDir();
	fs.mkdirSync(agentDir, { recursive: true });

	// Read bundled config as a template
	let bundledContent: string;
	try {
		bundledContent = fs.readFileSync(BUNDLED_CONFIG_FILE, "utf-8");
	} catch {
		// Bundled config missing — write a minimal default
		bundledContent = JSON.stringify(DEFAULT_CONFIG, null, 2) + "\n";
	}

	// Write the user config file atomically
	const tmp = globalFile + ".tmp";
	fs.writeFileSync(tmp, bundledContent, { encoding: "utf-8", mode: 0o644 });
	fs.renameSync(tmp, globalFile);

	return globalFile;
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Resolve the effective config by merging layers:
 *   bundled default → ~/.pi/agent/self-taught.json → flag overrides
 *
 * Re-reads the file every call so edits apply without reload.
 */
export function resolveConfig(): SelfTaughtConfig {
	let cfg = DEFAULT_CONFIG;

	// Layer 1: bundled defaults (from the self-taught.json shipped with the package)
	cfg = merge(cfg, readPartial(BUNDLED_CONFIG_FILE));

	// Layer 2: global user config (~/.pi/agent/self-taught.json)
	cfg = merge(cfg, readPartial(globalConfigFile()));

	// Layer 3: flag overrides (CLI flags, highest priority)
	cfg = merge(cfg, {
		enabled: _flagOverrides.disabled !== undefined ? !_flagOverrides.disabled : undefined,
		auto: _flagOverrides.auto,
		scope: _flagOverrides.scope,
		model: _flagOverrides.model,
	});

	return cfg;
}
