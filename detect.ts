/**
 * Change detection.
 *
 * Compares the current project state against a saved snapshot to determine
 * if skills need updating. Uses SHA-256 hashing of key project files.
 */

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import type { ProjectProfile } from "./project.ts";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ChangeDelta {
	hasChanges: boolean;
	changedAreas: string[];
	details: string;
}

export interface ProjectSnapshot {
	hash: string;
	profile: Partial<ProjectProfile>;
	skillTimestamps: Record<string, string>;
	generatedSkills: string[];
	lastAnalysis: string;
}

// ─── Key files to hash ───────────────────────────────────────────────────────

const KEY_FILES = [
	"package.json",
	"tsconfig.json",
	"AGENTS.md",
	"CLAUDE.md",
	"docs/PRD.md",
	".editorconfig",
	".prettierrc",
	"eslint.config.js",
	"eslint.config.ts",
	"biome.json",
];

// ─── Snapshot path ───────────────────────────────────────────────────────────

function snapshotDir(root: string): string {
	return path.join(root, CONFIG_DIR_NAME, "self-taught");
}

function snapshotPath(root: string): string {
	return path.join(snapshotDir(root), "snapshot.json");
}

// ─── Hashing ─────────────────────────────────────────────────────────────────

function computeHash(root: string): string {
	const hash = crypto.createHash("sha256");

	// Hash key files' contents
	for (const keyFile of KEY_FILES) {
		const filePath = path.join(root, keyFile);
		try {
			if (fs.existsSync(filePath)) {
				const content = fs.readFileSync(filePath);
				hash.update(keyFile);
				hash.update(content);
			}
		} catch {
			// skip unreadable files
		}
	}

	// Hash directory listing of src/ (or equivalent)
	const srcDirs = ["src", "lib", "cmd", "api", "app"];
	for (const dirName of srcDirs) {
		const dirPath = path.join(root, dirName);
		try {
			if (fs.existsSync(dirPath) && fs.statSync(dirPath).isDirectory()) {
				const entries = fs.readdirSync(dirPath).sort();
				hash.update(`dir:${dirName}`);
				for (const entry of entries) {
					hash.update(entry);
				}
			}
		} catch {
			// skip
		}
	}

	// Hash root-level file listing (filter meaningful files)
	try {
		const rootFiles = fs.readdirSync(root).filter((f) => !f.startsWith(".") || f === ".gitignore");
		hash.update("root-files:");
		for (const f of rootFiles.sort()) {
			hash.update(f);
		}
	} catch {
		// skip
	}

	return hash.digest("hex");
}

// ─── Change detection logic ──────────────────────────────────────────────────

function detectChangedAreas(oldProfile: Partial<ProjectProfile> | undefined, newProfile: ProjectProfile): string[] {
	const changed: string[] = [];

	if (!oldProfile) return ["initial"];

	// Tech stack
	if (
		JSON.stringify(oldProfile.techStack) !== JSON.stringify(newProfile.techStack)
	) {
		changed.push("tech-stack");
	}

	// Conventions
	if (
		JSON.stringify(oldProfile.conventions) !== JSON.stringify(newProfile.conventions)
	) {
		changed.push("conventions");
	}

	// Structure
	if (
		JSON.stringify(oldProfile.structure) !== JSON.stringify(newProfile.structure)
	) {
		changed.push("structure");
	}

	// Goals
	if (JSON.stringify(oldProfile.goals) !== JSON.stringify(newProfile.goals)) {
		changed.push("goals");
	}

	// Companion extensions
	if (
		oldProfile.companionExtensions?.memory !== newProfile.companionExtensions.memory ||
		oldProfile.companionExtensions?.memoryEntries !== newProfile.companionExtensions.memoryEntries
	) {
		changed.push("companions");
	}

	return changed;
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Detect changes between current project state and saved snapshot.
 */
export function detectChanges(root: string): ChangeDelta {
	const snapshot = loadSnapshot(root);
	const currentHash = computeHash(root);

	if (!snapshot) {
		return {
			hasChanges: true,
			changedAreas: ["initial"],
			details: "No previous snapshot found. Run /self-taught to generate initial snapshot.",
		};
	}

	if (snapshot.hash === currentHash) {
		return {
			hasChanges: false,
			changedAreas: [],
			details: "No changes detected since last analysis.",
		};
	}

	// Hash differs — detect which areas changed
	// We load the full profile to compare
	const changedAreas: string[] = ["files"];

	return {
		hasChanges: true,
		changedAreas,
		details: `Project hash changed from ${snapshot.hash.slice(0, 12)}... to ${currentHash.slice(0, 12)}...`,
	};
}

/**
 * Save a snapshot of the current project state.
 */
export function saveSnapshot(
	root: string,
	profile: ProjectProfile,
	skillTimestamps: Record<string, string>,
): void {
	const dir = snapshotDir(root);
	fs.mkdirSync(dir, { recursive: true });

	const snapshot: ProjectSnapshot = {
		hash: computeHash(root),
		profile: {
			techStack: profile.techStack,
			conventions: profile.conventions,
			structure: profile.structure,
			goals: profile.goals,
			companionExtensions: profile.companionExtensions,
		},
		skillTimestamps,
		generatedSkills: profile.generatedSkills,
		lastAnalysis: new Date().toISOString(),
	};

	// Atomic write
	const tmp = path.join(dir, "snapshot.json.tmp");
	fs.writeFileSync(tmp, JSON.stringify(snapshot, null, 2), "utf-8");
	fs.renameSync(tmp, snapshotPath(root));
}

/**
 * Load the saved snapshot. Returns null if none exists.
 */
export function loadSnapshot(root: string): ProjectSnapshot | null {
	const sp = snapshotPath(root);
	try {
		if (fs.existsSync(sp)) {
			return JSON.parse(fs.readFileSync(sp, "utf-8")) as ProjectSnapshot;
		}
	} catch {
		// corrupted or missing
	}
	return null;
}
