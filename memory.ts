/**
 * @aprimediet/memory integration.
 *
 * Uses the shared .pi/<project-id>.md marker (same algorithm as
 * @aprimediet/memory's project.ts) to probe memory availability.
 *
 * Port of @aprimediet/codewalker's compat.ts probe logic.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { getAgentDir, CONFIG_DIR_NAME, parseFrontmatter } from "@earendil-works/pi-coding-agent";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface MemoryCompat {
	memoryActive: boolean;
	memoryEntries: number;
	memorySummary: string;
	projectId: string | null;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Walk upward from cwd until we find a dir containing .pi/ or .git/.
 */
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

/**
 * Read an existing project marker: a .pi/*.md file with `pi-project: true` and `id:`.
 * Returns the id or null.
 */
function readMarkerId(configDir: string): string | null {
	if (!fs.existsSync(configDir)) return null;

	let names: string[];
	try {
		names = fs.readdirSync(configDir).filter((n) => n.endsWith(".md"));
	} catch {
		return null;
	}

	for (const name of names) {
		const file = path.join(configDir, name);
		try {
			const content = fs.readFileSync(file, "utf-8");
			const { frontmatter } = parseFrontmatter<Record<string, string>>(content);
			if (frontmatter && String(frontmatter["pi-project"]) === "true" && frontmatter.id) {
				return frontmatter.id;
			}
		} catch {
			// not a valid marker
		}
	}

	return null;
}

// ─── Public probe ────────────────────────────────────────────────────────────

/**
 * Probe whether @aprimediet/memory is active for the project at cwd.
 * Does NOT create any files — read-only.
 */
export function probeMemoryCompatibility(cwd: string): MemoryCompat {
	const root = findProjectRoot(cwd);
	const configDir = path.join(root, CONFIG_DIR_NAME);
	const projectId = readMarkerId(configDir);

	const base: MemoryCompat = {
		memoryActive: false,
		memoryEntries: 0,
		memorySummary: "",
		projectId,
	};

	if (!projectId) return base;

	// Locate the global memory dir
	const piHome = path.dirname(getAgentDir());
	const globalDir = path.join(piHome, "projects", projectId);
	const memoryDir = path.join(globalDir, "memory");

	if (!fs.existsSync(memoryDir)) return base;

	// Count entries
	const entriesDir = path.join(memoryDir, "entries");
	try {
		if (fs.existsSync(entriesDir)) {
			const files = fs.readdirSync(entriesDir);
			base.memoryEntries = files.filter((f) => f.endsWith(".md")).length;
		}
	} catch {
		// unreadable
	}

	// Read MEMORY.md (capped at 3000 chars)
	try {
		const memoryIndex = path.join(memoryDir, "MEMORY.md");
		if (fs.existsSync(memoryIndex)) {
			const content = fs.readFileSync(memoryIndex, "utf-8");
			base.memorySummary = content.length > 3000 ? content.slice(0, 3000) : content;
		}
	} catch {
		// unreadable
	}

	base.memoryActive = true;
	return base;
}
