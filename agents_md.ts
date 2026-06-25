/**
 * AGENTS.md reader and updater.
 *
 * Reads and updates the project's AGENTS.md to reference generated skills.
 * Uses marker comments for reliable replacement.
 */

import * as fs from "node:fs";
import * as path from "node:path";

// ─── Marker constants ────────────────────────────────────────────────────────

const SKILLS_TABLE_OPEN = "<!-- self-taught: skills-table -->";
const SKILLS_TABLE_CLOSE = "<!-- /self-taught: skills-table -->";

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Read AGENTS.md content. Returns null if file does not exist.
 */
export function readAGENTS(agentsPath: string): string | null {
	try {
		if (fs.existsSync(agentsPath)) {
			return fs.readFileSync(agentsPath, "utf-8");
		}
	} catch {
		// unreadable
	}
	return null;
}

/**
 * Ensure a skill is listed in AGENTS.md.
 * Returns true if the file was modified.
 */
export function ensureSkillInAGENTS(
	agentsPath: string,
	skillName: string,
	skillDescription: string,
	skillRelativePath: string,
): boolean {
	let content = readAGENTS(agentsPath);

	if (content === null) {
		// No AGENTS.md exists — we don't create it automatically
		// (the agent workflow asks the user first)
		return false;
	}

	const tableRow = `| \`${skillName}\` | ${skillDescription} | \`${skillRelativePath}\` |`;

	// Check if the skills table section already exists
	const openIdx = content.indexOf(SKILLS_TABLE_OPEN);
	const closeIdx = content.indexOf(SKILLS_TABLE_CLOSE);

	if (openIdx !== -1 && closeIdx !== -1 && closeIdx > openIdx) {
		// Section exists — check if this skill already appears
		const section = content.slice(openIdx, closeIdx + SKILLS_TABLE_CLOSE.length);

		if (section.includes(`| \`${skillName}\` |`)) {
			// Skill already in table — update its row
			const rowRegex = new RegExp(`(\\|\\s*\`${escapeRegex(skillName)}\`\\s*\\|\\s*).*?(\\s*\\|)`, "g");
			const updated = section.replace(rowRegex, `$1${skillDescription}$2`);
			if (updated !== section) {
				content = content.slice(0, openIdx) + updated + content.slice(closeIdx + SKILLS_TABLE_CLOSE.length);
				fs.writeFileSync(agentsPath, content, "utf-8");
				return true;
			}
			return false;
		}

		// Skill not in table — add row before the closing marker
		const beforeClose = content.slice(openIdx, closeIdx);
		const afterClose = content.slice(closeIdx);
		const newSection = beforeClose + tableRow + "\n" + afterClose;
		content = content.slice(0, openIdx) + newSection + content.slice(closeIdx + SKILLS_TABLE_CLOSE.length);
		fs.writeFileSync(agentsPath, content, "utf-8");
		return true;
	}

	// No skills table section — append one before any trailing content
	const tableSection = [
		"",
		"## Project Skills (managed by @aprimediet/self-taught)",
		"",
		"This project has auto-generated skills that coding agents should use when working here.",
		"Skills follow the [Agent Skills](https://agentskills.io/specification) standard.",
		"",
		SKILLS_TABLE_OPEN,
		"| Skill | Description | Location |",
		"|-------|-------------|----------|",
		tableRow,
		SKILLS_TABLE_CLOSE,
		"",
		"Agents: invoke these skills by reading the SKILL.md file at the listed location when the task",
		"matches the skill's description.",
		"",
	].join("\n");

	content = content.trimEnd() + "\n" + tableSection;
	fs.writeFileSync(agentsPath, content, "utf-8");
	return true;
}

/**
 * Remove a skill from AGENTS.md skills table.
 * Returns true if the file was modified.
 */
export function removeSkillFromAGENTS(agentsPath: string, skillName: string): boolean {
	const content = readAGENTS(agentsPath);
	if (content === null) return false;

	const openIdx = content.indexOf(SKILLS_TABLE_OPEN);
	const closeIdx = content.indexOf(SKILLS_TABLE_CLOSE);

	if (openIdx === -1 || closeIdx === -1 || closeIdx <= openIdx) return false;

	// Remove the row for this skill
	const rowRegex = new RegExp(`^\\|\\s*\`${escapeRegex(skillName)}\`\\s*\\|.*\\|\\s*$`, "gm");
	const section = content.slice(openIdx, closeIdx + SKILLS_TABLE_CLOSE.length);
	const updated = section.replace(rowRegex, "").replace(/\n{3,}/g, "\n\n");

	if (updated === section) return false; // nothing changed

	content = content.slice(0, openIdx) + updated + content.slice(closeIdx + SKILLS_TABLE_CLOSE.length);
	fs.writeFileSync(agentsPath, content, "utf-8");
	return true;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function escapeRegex(str: string): string {
	return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
