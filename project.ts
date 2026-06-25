/**
 * Project reader & analyzer.
 *
 * Read-only module that analyzes the current project and builds a ProjectProfile.
 * Ports heavily from @aprimediet/codewalker's detect.ts patterns.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { parseFrontmatter } from "@earendil-works/pi-coding-agent";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface TechStack {
	primary: string[];
	frameworks: string[];
	infrastructure: string[];
	packageManagers: string[];
}

export interface ProjectStructure {
	entryPoints: string[];
	keyDirectories: string[];
	configFiles: string[];
}

export interface ProjectProfile {
	projectName: string;
	techStack: TechStack;
	conventions: string[];
	structure: ProjectStructure;
	goals: string[];
	boundaries: string[];
	companionExtensions: {
		minion: boolean;
		memory: boolean;
		memoryEntries: number;
	};
	existingSkills: string[];
	generatedSkills: string[];
}

// ─── Language / framework detection constants ────────────────────────────────

const LANG_FILES: Array<{ file: string; lang: string }> = [
	{ file: "package.json", lang: "Node.js" },
	{ file: "tsconfig.json", lang: "TypeScript" },
	{ file: "requirements.txt", lang: "Python" },
	{ file: "pyproject.toml", lang: "Python" },
	{ file: "go.mod", lang: "Go" },
	{ file: "Cargo.toml", lang: "Rust" },
	{ file: "pom.xml", lang: "Java" },
	{ file: "build.gradle", lang: "Java/Kotlin" },
	{ file: "build.gradle.kts", lang: "Kotlin" },
	{ file: "Gemfile", lang: "Ruby" },
	{ file: "composer.json", lang: "PHP" },
	{ file: "mix.exs", lang: "Elixir" },
];

const FRAMEWORK_FILES: Array<{ file: string; name: string; infra?: boolean }> = [
	{ file: "next.config.js", name: "Next.js" },
	{ file: "next.config.ts", name: "Next.js" },
	{ file: "next.config.mjs", name: "Next.js" },
	{ file: "vite.config.ts", name: "Vite" },
	{ file: "vite.config.js", name: "Vite" },
	{ file: "nuxt.config.ts", name: "Nuxt.js" },
	{ file: "svelte.config.js", name: "SvelteKit" },
	{ file: "astro.config.mjs", name: "Astro" },
	{ file: "remix.config.js", name: "Remix" },
	{ file: "angular.json", name: "Angular" },
	{ file: "tailwind.config.ts", name: "Tailwind CSS" },
	{ file: "tailwind.config.js", name: "Tailwind CSS" },
	{ file: "biome.json", name: "Biome" },
	{ file: "Dockerfile", name: "Docker", infra: true },
	{ file: "docker-compose.yml", name: "Docker Compose", infra: true },
	{ file: ".github/workflows", name: "GitHub Actions", infra: true },
	{ file: ".gitlab-ci.yml", name: "GitLab CI", infra: true },
];

const NPM_FRAMEWORKS: Record<string, string> = {
	react: "React",
	vue: "Vue",
	express: "Express",
	fastify: "Fastify",
	hono: "Hono",
	"@nestjs/core": "NestJS",
	prisma: "Prisma",
	"@prisma/client": "Prisma",
	"drizzle-orm": "Drizzle ORM",
	"@trpc/server": "tRPC",
};

const TEST_DIRS = ["test", "tests", "__tests__", "spec"];
const TEST_CONFIGS = ["vitest.config.ts", "vitest.config.js", "jest.config.ts", "jest.config.js"];

// ─── Helpers ─────────────────────────────────────────────────────────────────

function exists(root: string, ...parts: string[]): boolean {
	return fs.existsSync(path.join(root, ...parts));
}

function readFileSafe(root: string, ...parts: string[]): string {
	try {
		return fs.readFileSync(path.join(root, ...parts), "utf-8");
	} catch {
		return "";
	}
}

// ─── Tech stack detection ────────────────────────────────────────────────────

function detectTechStack(root: string): TechStack {
	const primary = new Set<string>();
	const frameworks = new Set<string>();
	const infrastructure = new Set<string>();
	const packageManagers = new Set<string>();

	for (const d of LANG_FILES) {
		if (exists(root, d.file)) primary.add(d.lang);
	}

	for (const d of FRAMEWORK_FILES) {
		if (exists(root, d.file)) {
			if (d.infra) infrastructure.add(d.name);
			else frameworks.add(d.name);
		}
	}

	if (exists(root, "package-lock.json")) packageManagers.add("npm");
	if (exists(root, "yarn.lock")) packageManagers.add("yarn");
	if (exists(root, "pnpm-lock.yaml")) packageManagers.add("pnpm");
	if (exists(root, "bun.lock")) packageManagers.add("bun");

	// Parse package.json deps for additional frameworks
	try {
		const pkg = JSON.parse(readFileSafe(root, "package.json"));
		const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
		for (const [dep, label] of Object.entries(NPM_FRAMEWORKS)) {
			if (dep in deps) frameworks.add(label);
		}
	} catch {
		// no package.json or parse error
	}

	return {
		primary: [...primary],
		frameworks: [...frameworks],
		infrastructure: [...infrastructure],
		packageManagers: [...packageManagers],
	};
}

// ─── Structure detection ─────────────────────────────────────────────────────

function detectStructure(root: string): ProjectStructure {
	const entryPoints: string[] = [];
	const keyDirectories: string[] = [];
	const configFiles: string[] = [];

	// Entry point candidates
	const entryCandidates = [
		"src/index.ts",
		"src/index.js",
		"src/main.ts",
		"src/main.js",
		"index.ts",
		"index.js",
		"main.py",
		"main.go",
		"cmd/",
		"api/",
		"routes/",
		"app.ts",
		"app.js",
	];
	for (const e of entryCandidates) {
		if (exists(root, e)) entryPoints.push(e);
	}

	// Key directories
	const dirCandidates = ["src", "lib", "tests", "test", "docs", "scripts", "cmd", "api", "routes", "public", "assets"];
	for (const d of dirCandidates) {
		if (exists(root, d) && fs.statSync(path.join(root, d)).isDirectory()) {
			keyDirectories.push(d);
		}
	}

	// Config files
	const configCandidates = [
		"package.json",
		"tsconfig.json",
		".env.example",
		".env",
		".editorconfig",
		".prettierrc",
		"eslint.config.js",
		"eslint.config.ts",
		"biome.json",
		"Dockerfile",
		"docker-compose.yml",
		"vitest.config.ts",
		"vitest.config.js",
		"jest.config.ts",
		"jest.config.js",
		".github/workflows",
	];
	for (const c of configCandidates) {
		if (exists(root, c)) configFiles.push(c);
	}

	return { entryPoints, keyDirectories, configFiles };
}

// ─── Conventions detection ───────────────────────────────────────────────────

function detectConventions(root: string): string[] {
	const found: string[] = [];

	const conventionFiles = [
		"AGENTS.md",
		"CLAUDE.md",
		".editorconfig",
		".prettierrc",
		"eslint.config.js",
		"eslint.config.ts",
		"biome.json",
		"CONTRIBUTING.md",
		".github/CONTRIBUTING.md",
	];

	for (const f of conventionFiles) {
		if (exists(root, f)) found.push(f);
	}

	// Check docs/ directory for convention-related files
	const docsDir = path.join(root, "docs");
	if (exists(root, "docs") && fs.statSync(docsDir).isDirectory()) {
		try {
			const docsFiles = fs.readdirSync(docsDir);
			for (const df of docsFiles) {
				if (df.toLowerCase().includes("convention") || df.toLowerCase().includes("style") || df.toLowerCase().includes("guide")) {
					found.push(`docs/${df}`);
				}
			}
		} catch {
			// skip
		}
	}

	return found;
}

// ─── Goals & boundaries detection ────────────────────────────────────────────

function detectGoals(root: string): string[] {
	const goals: string[] = [];

	// Search in README.md
	const readme = readFileSafe(root, "README.md");
	if (readme) {
		// Look for Goals, Non-Goals, Objectives sections
		const goalSection = readme.match(/^##\s+(Goals|Non-Goals|Objectives|Problem\s+Statement)([\s\S]*?)(?=^##\s)/im);
		if (goalSection) goals.push(`From README.md: ${goalSection[0].slice(0, 500)}`);
	}

	// PRD candidates
	const prdCandidates = [
		"docs/PRD.md",
		"docs/prd.md",
		"PRD.md",
		".pi/prd.md",
		"PRODUCT.md",
		"SPEC.md",
	];
	for (const p of prdCandidates) {
		const content = readFileSafe(root, ...p.split("/"));
		if (content) {
			// Look for goal-related headings
			const matches = content.match(/^##\s+(Goals|Non-Goals|Overview|Problem)([\s\S]*?)(?=^##\s)/gim);
			if (matches) {
				for (const m of matches) {
					goals.push(`From ${p}: ${m.slice(0, 300)}`);
				}
			}
			if (goals.length === 0) {
				// Include first 200 chars as summary
				goals.push(`From ${p}: ${content.slice(0, 200)}`);
			}
		}
	}

	return goals;
}

function detectBoundaries(root: string): string[] {
	const boundaries: string[] = [];

	// Check README for scope/constraints
	const readme = readFileSafe(root, "README.md");
	if (readme) {
		const sections = readme.match(/^##\s+(Scope|Boundaries|Constraints|Limitations|Non-Goals)([\s\S]*?)(?=^##\s)/im);
		if (sections) boundaries.push(sections[0].slice(0, 500));
	}

	// Check PRD for boundaries
	const prdContent = readFileSafe(root, "docs", "PRD.md") || readFileSafe(root, "PRD.md");
	if (prdContent) {
		const boundSection = prdContent.match(/^##\s+(Boundaries|Constraints|Limitations)([\s\S]*?)(?=^##\s)/im);
		if (boundSection) boundaries.push(`From PRD: ${boundSection[0].slice(0, 500)}`);
	}

	return boundaries;
}

// ─── Existing skills detection ───────────────────────────────────────────────

function detectExistingSkills(root: string): string[] {
	const skills: string[] = [];

	// Look in project-level skills dirs
	const skillDirs = [
		path.join(root, ".pi", "skills"),
		path.join(root, ".agents", "skills"),
	];

	for (const dir of skillDirs) {
		if (!exists(dir) || !fs.statSync(dir).isDirectory()) continue;
		try {
			const entries = fs.readdirSync(dir);
			for (const entry of entries) {
				const skillDir = path.join(dir, entry);
				if (fs.statSync(skillDir).isDirectory() && exists(skillDir, "SKILL.md")) {
					skills.push(entry);
				}
			}
		} catch {
			// skip
		}
	}

	return skills;
}

// ─── Test framework detection ────────────────────────────────────────────────

export function hasTestFramework(root: string): boolean {
	return TEST_DIRS.some((d) => exists(root, d)) || TEST_CONFIGS.some((f) => exists(root, f));
}

export function detectTestFramework(root: string): string | null {
	for (const f of TEST_CONFIGS) {
		if (exists(root, f)) {
			if (f.startsWith("vitest")) return "vitest";
			if (f.startsWith("jest")) return "jest";
		}
	}
	// Check package.json for test deps
	try {
		const pkg = JSON.parse(readFileSafe(root, "package.json"));
		const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
		if ("vitest" in deps) return "vitest";
		if ("jest" in deps) return "jest";
		if ("mocha" in deps) return "mocha";
		if ("ava" in deps) return "ava";
		if ("tape" in deps) return "tape";
	} catch {
		// skip
	}
	return null;
}

// ─── Has API endpoints? ──────────────────────────────────────────────────────

export function hasApiEndpoints(root: string): boolean {
	// Check for common API patterns
	const apiIndicators = [
		"src/api/",
		"src/routes/",
		"api/",
		"routes/",
		"src/trpc/",
		"src/graphql/",
	];
	for (const ind of apiIndicators) {
		if (exists(root, ind)) return true;
	}

	// Check package.json for API frameworks
	try {
		const pkg = JSON.parse(readFileSafe(root, "package.json"));
		const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
		const apiDeps = ["express", "fastify", "hono", "@trpc/server", "graphql", "nestjs", "next"];
		for (const dep of apiDeps) {
			if (dep in deps || Object.keys(deps).some((k) => k.includes(dep))) return true;
		}
	} catch {
		// skip
	}

	return false;
}

// ─── Has database? ───────────────────────────────────────────────────────────

export function hasDatabase(root: string): boolean {
	try {
		const pkg = JSON.parse(readFileSafe(root, "package.json"));
		const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
		const dbDeps = [
			"prisma",
			"@prisma/client",
			"drizzle-orm",
			"typeorm",
			"mongoose",
			"mongodb",
			"pg",
			"mysql2",
			"sqlite3",
			"better-sqlite3",
			"redis",
			"ioredis",
		];
		return dbDeps.some((d) => d in deps);
	} catch {
		return false;
	}
}

// ─── Has CI/CD? ──────────────────────────────────────────────────────────────

export function hasCICD(root: string): boolean {
	return exists(root, ".github", "workflows") || exists(root, ".gitlab-ci.yml");
}

// ─── Has Docker? ─────────────────────────────────────────────────────────────

export function hasDocker(root: string): boolean {
	return exists(root, "Dockerfile") || exists(root, "docker-compose.yml");
}

// ─── Has documentation site? ─────────────────────────────────────────────────

export function hasDocsSite(root: string): boolean {
	return exists(root, "docusaurus.config.ts") ||
		exists(root, "docusaurus.config.js") ||
		exists(root, "next.config.js") || exists(root, "next.config.ts") ||
		exists(root, "astro.config.mjs") ||
		exists(root, "docs") && fs.existsSync(path.join(root, "docs", "README.md"));
}

// ─── Has monorepo workspaces? ────────────────────────────────────────────────

export function hasMonorepo(root: string): boolean {
	try {
		const pkg = JSON.parse(readFileSafe(root, "package.json"));
		return !!(pkg.workspaces || pkg.workspaces || Array.isArray(pkg.workspaces));
	} catch {
		return false;
	}
}

// ─── Has database migrations? ────────────────────────────────────────────────

export function hasMigrations(root: string): boolean {
	const migrationDirs = ["prisma/migrations", "migrations", "db/migrations"];
	for (const d of migrationDirs) {
		if (exists(root, d)) return true;
	}
	try {
		const pkg = JSON.parse(readFileSafe(root, "package.json"));
		const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
		const migrationDeps = ["prisma", "drizzle-kit", "typeorm", "knex", "db-migrate"];
		return migrationDeps.some((d) => d in deps);
	} catch {
		return false;
	}
}

// ─── Main analyzer ───────────────────────────────────────────────────────────

export function analyzeProject(root: string): ProjectProfile {
	const projectName = path.basename(root);

	const profile: ProjectProfile = {
		projectName,
		techStack: detectTechStack(root),
		conventions: detectConventions(root),
		structure: detectStructure(root),
		goals: detectGoals(root),
		boundaries: detectBoundaries(root),
		companionExtensions: {
			minion: false,
			memory: false,
			memoryEntries: 0,
		},
		existingSkills: detectExistingSkills(root),
		generatedSkills: [],
	};

	// Check for companion extension markers (lightweight probe)
	const configDir = path.join(root, ".pi");
	if (exists(configDir) && fs.statSync(configDir).isDirectory()) {
		try {
			const files = fs.readdirSync(configDir).filter((n) => n.endsWith(".md"));
			for (const f of files) {
				try {
					const content = fs.readFileSync(path.join(configDir, f), "utf-8");
					const { frontmatter } = parseFrontmatter<Record<string, string>>(content);
					if (frontmatter && String(frontmatter["pi-project"]) === "true") {
						// A project marker exists — memory/minion may be active
						// (full probe is in memory.ts)
						profile.companionExtensions.memory = true; // marker exists
						break;
					}
				} catch {
					// skip
				}
			}
		} catch {
			// skip
		}
	}

	// Detect generated skills by looking for self-taught tracking section
	try {
		const snapshotPath = path.join(root, ".pi", "self-taught", "snapshot.json");
		if (exists(snapshotPath)) {
			const snapshot = JSON.parse(readFileSafe(snapshotPath));
			if (snapshot.generatedSkills && Array.isArray(snapshot.generatedSkills)) {
				profile.generatedSkills = snapshot.generatedSkills;
			}
		}
	} catch {
		// skip
	}

	return profile;
}

// ─── Individual analysis exports ─────────────────────────────────────────────

export function readProjectGoals(root: string): string[] {
	return detectGoals(root);
}

export function readProjectConventions(root: string): string[] {
	return detectConventions(root);
}

export function readProjectStructure(root: string): ProjectStructure {
	return detectStructure(root);
}
