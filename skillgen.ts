/**
 * Skill generator engine.
 *
 * Takes a ProjectProfile and produces valid agentskills.io SKILL.md files.
 * Determines skill needs, generates content, and handles placement.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import * as fs from "node:fs";
import * as path from "node:path";
import type { ProjectProfile } from "./project.ts";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface PhaseDefinition {
	name: string;
	instructions: string;
	checklist: string[];
}

export interface SkillSpec {
	name: string;
	description: string;
	compatibility?: string;
	metadata?: Record<string, string>;
	allowedTools?: string[];
	phases: PhaseDefinition[];
	references?: string[];
	scripts?: string[];
}

export interface SkillGenerationResult {
	skillSpec: SkillSpec;
	skillFilePath: string;
	placement: "global" | "project";
	updatedAGENTS: boolean;
	writtenToMemory: boolean;
}

// ─── Skill need heuristics ───────────────────────────────────────────────────

const SKILL_HEURISTICS: Array<{
	id: string;
	description: string;
	check: (p: ProjectProfile) => boolean;
	generate: (p: ProjectProfile) => SkillSpec;
}> = [
	{
		id: "test-workflow",
		description: "How to run tests, add tests, and interpret test results.",
		check: (p) => {
			const hasTestDir = p.structure.keyDirectories.some((d) => ["test", "tests", "__tests__", "spec"].includes(d));
			const hasTestConfig = p.structure.configFiles.some((f) => f.startsWith("vitest") || f.startsWith("jest"));
			return hasTestDir || hasTestConfig;
		},
		generate: (p) => generateTestSkill(p),
	},
	{
		id: "build-deploy",
		description: "Build, docker, and deploy workflow for this project.",
		check: (p) => {
			return p.techStack.infrastructure.some((i) => i.includes("Docker"));
		},
		generate: (p) => generateBuildDeploySkill(p),
	},
	{
		id: "api-workflow",
		description: "How to add, modify, and test API endpoints in this project.",
		check: (p) => {
			return (
				p.structure.entryPoints.some((e) => e.startsWith("api/") || e.startsWith("routes/")) ||
				p.structure.keyDirectories.some((d) => d === "api" || d === "routes") ||
				p.techStack.frameworks.some((f) => ["Express", "Fastify", "Hono", "NestJS", "tRPC", "Next.js"].includes(f))
			);
		},
		generate: (p) => generateApiSkill(p),
	},
	{
		id: "db-workflow",
		description: "Database migration, query, and schema conventions for this project.",
		check: (p) => {
			// Check for DB indicators via package.json
			try {
				const pkgPath = path.join(p.projectName, "package.json");
				// We can't easily check here since we don't have root, so check frameworks
				return p.techStack.frameworks.some((f) => ["Prisma", "Drizzle ORM"].includes(f));
			} catch {
				return false;
			}
		},
		generate: (p) => generateDbSkill(p),
	},
	{
		id: "agent-workflow",
		description: "Guidelines for AI coding agents working on this multi-extension project.",
		check: (p) => {
			return p.companionExtensions.memory || p.companionExtensions.minion || p.existingSkills.length > 0;
		},
		generate: (p) => generateAgentSkill(p),
	},
	{
		id: "workspace-workflow",
		description: "Monorepo package structure and cross-package development patterns.",
		check: () => false, // Placeholder — monorepo detection available via hasMonorepo()
		generate: (p) => generateWorkspaceSkill(p),
	},
	{
		id: "docs-workflow",
		description: "Documentation conventions and build process for this project.",
		check: (p) => {
			return p.structure.keyDirectories.includes("docs");
		},
		generate: (p) => generateDocsSkill(p),
	},
	{
		id: "ci-workflow",
		description: "CI/CD pipeline management and conventions for this project.",
		check: (p) => {
			return p.techStack.infrastructure.some((i) => i.includes("Actions") || i.includes("CI"));
		},
		generate: (p) => generateCISkill(p),
	},
	{
		id: "migration-workflow",
		description: "Database schema migration patterns and best practices.",
		check: () => false, // Placeholder — migration detection available via hasMigrations()
		generate: (p) => generateMigrationSkill(p),
	},
];

// ─── Public API ──────────────────────────────────────────────────────────────

export function determineSkillNeeds(profile: ProjectProfile): SkillSpec[] {
	const skills: SkillSpec[] = [];

	// Check against existing generated skills to avoid duplicates
	const existing = new Set(profile.generatedSkills);

	for (const h of SKILL_HEURISTICS) {
		if (existing.has(h.id)) continue; // already generated
		if (h.check(profile)) {
			skills.push(h.generate(profile));
		}
	}

	return skills;
}

export function generateSkillFile(spec: SkillSpec, placementDir: string): string {
	const skillDir = path.join(placementDir, spec.name);

	// Validate name
	if (!isValidSkillName(spec.name)) {
		throw new Error(`Invalid skill name "${spec.name}": must be lowercase, hyphens only, match directory name.`);
	}

	// Validate description length
	if (spec.description.length > 1024) {
		throw new Error(`Description for "${spec.name}" is ${spec.description.length} chars (max 1024).`);
	}

	// Create directory
	fs.mkdirSync(skillDir, { recursive: true });

	// Write SKILL.md
	const skilFilePath = path.join(skillDir, "SKILL.md");
	const content = buildSkillContent(spec);
	fs.writeFileSync(skilFilePath, content, "utf-8");

	// Write references if any
	if (spec.references && spec.references.length > 0) {
		const refDir = path.join(skillDir, "references");
		fs.mkdirSync(refDir, { recursive: true });
		// References are placeholders — the actual content comes from the agent workflow
		for (const ref of spec.references) {
			const refPath = path.join(refDir, ref);
			if (!fs.existsSync(refPath)) {
				fs.writeFileSync(refPath, `# ${ref}\n\nReference content for ${spec.name} skill.\n`, "utf-8");
			}
		}
	}

	// Write scripts if any
	if (spec.scripts && spec.scripts.length > 0) {
		const scriptDir = path.join(skillDir, "scripts");
		fs.mkdirSync(scriptDir, { recursive: true });
		for (const script of spec.scripts) {
			const scriptPath = path.join(scriptDir, script);
			if (!fs.existsSync(scriptPath)) {
				fs.writeFileSync(scriptPath, `#!/usr/bin/env bash\n# ${script} — helper for ${spec.name} skill\necho "Not yet implemented."\n`, { mode: 0o755 });
			}
		}
	}

	return skilFilePath;
}

export function updateSkillFile(spec: SkillSpec, existingPath: string): void {
	// Validate before writing
	if (!isValidSkillName(spec.name)) {
		throw new Error(`Invalid skill name "${spec.name}".`);
	}
	if (spec.description.length > 1024) {
		throw new Error(`Description for "${spec.name}" is ${spec.description.length} chars (max 1024).`);
	}

	const content = buildSkillContent(spec);
	fs.writeFileSync(existingPath, content, "utf-8");
}

export function resolvePlacementDir(placement: "global" | "project", root: string): string {
	if (placement === "global") {
		return path.join(getAgentDir(), "skills");
	}
	// Project placement — default to .pi/skills/ which is auto-discovered by pi
	return path.join(root, ".pi", "skills");
}

export async function placementChoice(
	skillName: string,
	ctx: ExtensionContext,
	scopeOverride?: "global" | "project" | "ask",
): Promise<"global" | "project"> {
	if (scopeOverride && scopeOverride !== "ask") return scopeOverride;

	if (ctx.hasUI) {
		const choice = await ctx.ui.select(`Where to save skill "${skillName}"?`, [
			{ value: "global", label: "Global (~/.pi/agent/skills/) — reusable across projects" },
			{ value: "project", label: "Project (.pi/skills/) — only for this project" },
		]);
		if (choice === "global") return "global";
		return "project";
	}

	// Non-interactive: default to project
	return "project";
}

// ─── Validation ──────────────────────────────────────────────────────────────

export function isValidSkillName(name: string): boolean {
	return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) && name.length >= 1 && name.length <= 64;
}

// ─── Content builder ─────────────────────────────────────────────────────────

function buildSkillContent(spec: SkillSpec): string {
	const lines: string[] = ["---", `name: ${spec.name}`, `description: ${spec.description}`];

	if (spec.compatibility) {
		lines.push(`compatibility: ${spec.compatibility}`);
	}

	if (spec.metadata && Object.keys(spec.metadata).length > 0) {
		lines.push("metadata:");
		for (const [k, v] of Object.entries(spec.metadata)) {
			lines.push(`  ${k}: ${v}`);
		}
	}

	if (spec.allowedTools && spec.allowedTools.length > 0) {
		lines.push(`allowed-tools: ${spec.allowedTools.join(" ")}`);
	}

	lines.push("---", "");

	// Title
	const title = spec.name
		.split("-")
		.map((w) => w.charAt(0).toUpperCase() + w.slice(1))
		.join(" ");
	lines.push(`# ${title}`, "");

	// When to Use
	lines.push("## When to Use This Skill", "");
	lines.push(spec.description, "");

	// Prerequisites
	lines.push("## Prerequisites", "");
	if (spec.compatibility) {
		lines.push(`- Compatibility: ${spec.compatibility}`);
	}
	lines.push("- Review the project's AGENTS.md for conventions", "");
	lines.push("");

	// Workflow
	lines.push("## Workflow", "");
	for (const phase of spec.phases) {
		lines.push(`### Phase ${spec.phases.indexOf(phase) + 1} — ${phase.name}`, "");
		lines.push(phase.instructions, "");
	}

	// Checklist
	lines.push("## Checklist", "");
	for (const phase of spec.phases) {
		for (const item of phase.checklist) {
			lines.push(`- [ ] ${item}`);
		}
	}

	lines.push("");

	// Troubleshooting
	lines.push("## Troubleshooting", "");
	lines.push("Refer to the project's documentation and AGENTS.md for project-specific conventions.");
	lines.push("");

	return lines.join("\n");
}

// ─── Skill generators ────────────────────────────────────────────────────────

function generateTestSkill(profile: ProjectProfile): SkillSpec {
	const framework = profile.techStack.primary.includes("TypeScript") ? "vitest" : "pytest";
	const testDir = profile.structure.keyDirectories.find(
		(d) => ["test", "tests", "__tests__", "spec"].includes(d),
	) ?? "tests";

	return {
		name: "test-workflow",
		description: `Run tests, add tests, and interpret test results in this ${profile.techStack.primary.join("/") || "project"} project using ${framework}. Use when asked to test, add tests, fix failures, or verify coverage.`,
		compatibility: `Requires ${framework}`,
		metadata: { framework, "test-dir": testDir, project: profile.projectName },
		phases: [
			{
				name: "Run Tests",
				instructions: `Run the test suite:\n\`\`\`bash\nnpx ${framework} run\n\`\`\``,
				checklist: ["Tests pass locally"],
			},
			{
				name: "Run With Coverage",
				instructions: `Run tests with coverage:\n\`\`\`bash\nnpx ${framework} run --coverage\n\`\`\``,
				checklist: ["Coverage report generated"],
			},
			{
				name: "Add Tests",
				instructions: [
					"1. Locate the source file in the project",
					`2. Find or create the corresponding test file in \`${testDir}/\``,
					"3. Follow existing test patterns (describe/it blocks, assertions)",
					"4. Run tests to confirm they pass",
				].join("\n"),
				checklist: ["New tests follow project conventions", "Edge cases covered", "No flaky patterns"],
			},
		],
	};
}

function generateBuildDeploySkill(profile: ProjectProfile): SkillSpec {
	return {
		name: "build-deploy",
		description: `Build, dockerize, and deploy this ${profile.techStack.primary.join("/") || "project"} project. Use when building, containerizing, or deploying the application.`,
		compatibility: "Requires Docker",
		metadata: { project: profile.projectName },
		phases: [
			{
				name: "Build",
				instructions: profile.techStack.primary.includes("Node.js")
					? "```bash\nnpm run build\n```"
					: "Follow the project's build instructions in README.md",
				checklist: ["Build completes without errors"],
			},
			{
				name: "Docker Build",
				instructions: "```bash\ndocker build -t <project-name> .\n```",
				checklist: ["Docker image builds successfully"],
			},
			{
				name: "Deploy",
				instructions: "Follow the deployment instructions in the project's README.md or docs/.",
				checklist: ["Deployment verified"],
			},
		],
	};
}

function generateApiSkill(profile: ProjectProfile): SkillSpec {
	const framework = profile.techStack.frameworks.find(
		(f) => ["Express", "Fastify", "Hono", "NestJS", "tRPC", "Next.js"].includes(f),
	) ?? "the API framework";

	return {
		name: "api-workflow",
		description: `How to add, modify, and test API endpoints in this ${framework} project. Use when working with API routes, endpoints, or request handling.`,
		metadata: { framework, project: profile.projectName },
		phases: [
			{
				name: "Find Existing Routes",
				instructions: "Examine the project's route/endpoint files (usually in `api/`, `routes/`, or `src/`) to understand the current API structure and patterns.",
				checklist: ["Existing route patterns identified"],
			},
			{
				name: "Add or Modify Endpoint",
				instructions: [
					"1. Follow the existing route pattern (file naming, handler signature, validation)",
					"2. Add input validation following project conventions",
					"3. Handle errors consistently with existing endpoints",
				].join("\n"),
				checklist: ["New endpoint follows project conventions", "Input validation added", "Error handling consistent"],
			},
			{
				name: "Test the Endpoint",
				instructions: "Run the project's test suite or manual curl/httpie tests to confirm the endpoint works correctly.",
				checklist: ["Endpoint tested and working"],
			},
		],
	};
}

function generateDbSkill(profile: ProjectProfile): SkillSpec {
	return {
		name: "db-workflow",
		description: `Database operations for this project. Use when working with database schemas, queries, migrations, or data access layers.`,
		metadata: { project: profile.projectName },
		phases: [
			{
				name: "Check Schema",
				instructions: "Locate and read the database schema files (prisma/schema.prisma, db/schema.ts, or similar) to understand the data model.",
				checklist: ["Schema structure understood"],
			},
			{
				name: "Run Migrations",
				instructions: "Follow the project's migration workflow (e.g., `npx prisma migrate dev`, `npx drizzle-kit push`, etc.)",
				checklist: ["Migrations run cleanly"],
			},
			{
				name: "Add Queries",
				instructions: "Follow the project's data access patterns (repository, service, or query builder). Use existing queries as templates.",
				checklist: ["Queries follow project patterns", "Error handling consistent"],
			},
		],
	};
}

function generateAgentSkill(profile: ProjectProfile): SkillSpec {
	return {
		name: "agent-workflow",
		description: `Guidelines for AI coding agents working on this ${profile.projectName} project. Use when onboarding a new agent or when coordinating multiple agents on this codebase.`,
		metadata: {
			project: profile.projectName,
			"has-memory": String(profile.companionExtensions.memory),
		},
		phases: [
			{
				name: "Read Onboarding Documents",
				instructions: [
					"- Read AGENTS.md for agent-specific conventions",
					"- Read CLAUDE.md if present for Claude Code conventions",
					"- Read docs/PRD.md or README.md for product context",
				].join("\n"),
				checklist: ["AGENTS.md read", "PRD/README context understood"],
			},
			{
				name: "Check Companion Extensions",
				instructions: [
					profile.companionExtensions.memory
						? "- `@aprimediet/memory`: use `memory_write`/`memory_search` for persistent knowledge"
						: "",
					profile.companionExtensions.minion
						? "- `@aprimediet/minion`: use `todo_write` for task tracking, `subagent` for delegation"
						: "",
					"- Use `memory_write` to save durable facts about the project",
					"- Use `todo_write` to track multi-step work",
				]
					.filter(Boolean)
					.join("\n"),
				checklist: ["Companion extensions status checked"],
			},
			{
				name: "Follow Conventions",
				instructions: [
					"- Use `memory_write` to save durable facts and decisions",
					"- Use `todo_write` to track multi-step work with clear progress",
					"- Use `subagent` for independent parallel tasks",
					"- Run `/learn-this` if available before starting work on new areas",
				].join("\n"),
				checklist: ["Conventions followed consistently"],
			},
		],
	};
}

function generateWorkspaceSkill(profile: ProjectProfile): SkillSpec {
	return {
		name: "workspace-workflow",
		description: `Monorepo workspace conventions for ${profile.projectName}. Use when working across packages or adding new workspace members.`,
		metadata: { project: profile.projectName },
		phases: [
			{
				name: "Understand Workspace Structure",
				instructions: "Read the root package.json `workspaces` field and explore the package directories to understand the monorepo layout.",
				checklist: ["Workspace structure understood"],
			},
			{
				name: "Cross-Package Work",
				instructions: "When making changes that span packages, ensure all affected packages are updated and tested. Run root-level scripts for cross-package commands.",
				checklist: ["All affected packages updated", "Cross-package tests pass"],
			},
		],
	};
}

function generateDocsSkill(profile: ProjectProfile): SkillSpec {
	return {
		name: "docs-workflow",
		description: `Documentation conventions for ${profile.projectName}. Use when writing, updating, or building project documentation.`,
		metadata: { project: profile.projectName, "docs-dir": "docs/" },
		phases: [
			{
				name: "Find Documentation",
				instructions: "Documentation lives in the `docs/` directory. Read existing docs to understand the tone, structure, and format.",
				checklist: ["Existing documentation reviewed"],
			},
			{
				name: "Write or Update Docs",
				instructions: "Follow the existing documentation style and format. Use relative links for cross-references. Add new files to relevant subdirectories.",
				checklist: ["New docs follow existing style", "Cross-references use relative paths"],
			},
		],
	};
}

function generateCISkill(profile: ProjectProfile): SkillSpec {
	return {
		name: "ci-workflow",
		description: `CI/CD pipeline conventions for ${profile.projectName}. Use when modifying CI configuration or debugging pipeline failures.`,
		metadata: { project: profile.projectName },
		phases: [
			{
				name: "Understand CI Configuration",
				instructions: "Read the CI configuration files (`.github/workflows/`, `.gitlab-ci.yml`, etc.) to understand the pipeline structure.",
				checklist: ["CI pipeline structure understood"],
			},
			{
				name: "Modify Pipeline",
				instructions: "Make changes to the CI configuration following existing patterns. Run the pipeline to confirm changes work.",
				checklist: ["CI changes follow existing patterns", "Pipeline passes"],
			},
		],
	};
}

function generateMigrationSkill(profile: ProjectProfile): SkillSpec {
	return {
		name: "migration-workflow",
		description: `Database migration patterns for ${profile.projectName}. Use when creating or applying database migrations.`,
		metadata: { project: profile.projectName },
		phases: [
			{
				name: "Create Migration",
				instructions: "Follow the project's migration tool to create a new migration with a descriptive name.",
				checklist: ["Migration created with descriptive name"],
			},
			{
				name: "Apply and Verify",
				instructions: "Apply the migration and verify it works correctly. Roll back if issues arise.",
				checklist: ["Migration applied successfully", "Verified locally"],
			},
		],
	};
}
