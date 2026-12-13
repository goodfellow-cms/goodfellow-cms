import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../../..");

/**
 * Coding agents auto-load the root `AGENTS.md` together with every ancestor `AGENTS.md` along the path being edited,
 * and many tools silently truncate instructions past ~24–32 KB. Keep every `AGENTS.md` small and move detailed
 * subsystem references into on-demand files under `architecture/`.
 */
const ROOT_MAX_BYTES = 16_000;
const NESTED_MAX_BYTES = 8_000;
const COMBINED_MAX_BYTES = 24_000;
const MAX_PROSE_LINE_CHARS = 120;

const SKIP_DIRS = new Set([".git", ".next", ".turbo", ".wrangler", "coverage", "dist", "node_modules", "out"]);

/** Walks `dir`, skipping ignored/generated folders, and returns repo-relative POSIX paths matching `keep`. */
async function walk(dir: string, keep: (relPath: string, name: string) => boolean): Promise<string[]> {
  const found: string[] = [];
  async function visit(current: string): Promise<void> {
    const entries = await readdir(current, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const full = join(current, entry.name);
      const rel = relative(ROOT, full).split(sep).join("/");
      if (entry.isDirectory()) {
        if (
          SKIP_DIRS.has(entry.name) ||
          entry.name.startsWith(".site") ||
          entry.name === ".broker" ||
          rel === "packages/create-goodfellow/templates"
        ) {
          continue;
        }
        await visit(full);
      } else if (entry.isFile() && keep(rel, entry.name)) {
        found.push(rel);
      }
    }
  }
  await visit(dir);
  return found.sort();
}

/** GitHub-style heading slug used to verify `#anchor` fragments in markdown links. */
function headingSlug(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replaceAll(/[`*_~]/g, "")
    .replaceAll(/[^\p{L}\p{N}\s-]/gu, "")
    .replaceAll(" ", "-");
}

/**
 * Follows CommonMark's fenced code blocks line by line: a fence is three or more backticks or tildes after at most three
 * spaces, and only a fence of the same character, at least as long, with nothing but spaces after it, closes it.
 * Returns a function that says whether a line is a fence or inside a code block.
 */
function codeLines(): (line: string) => boolean {
  let open: { char: string; length: number } | undefined;
  return (line) => {
    let indent = 0;
    while (indent < line.length && line[indent] === " ") indent += 1;
    const char = line[indent];
    let length = 0;
    if (indent <= 3 && (char === "`" || char === "~")) {
      while (line[indent + length] === char) length += 1;
    }
    const rest = line.slice(indent + length);
    if (open) {
      if (char === open.char && length >= open.length && rest.trim() === "") open = undefined;
      return true;
    }
    if (length >= 3 && char !== undefined && !(char === "`" && rest.includes("`"))) {
      open = { char, length };
      return true;
    }
    return false;
  };
}

/** Collects GitHub-style anchor slugs for every heading in a markdown file (handling duplicates `-1`, `-2`, …). */
function headingSlugs(markdown: string): Set<string> {
  const slugs = new Set<string>();
  const counts = new Map<string, number>();
  const isCode = codeLines();
  for (const raw of markdown.split("\n")) {
    const line = raw.trimEnd();
    if (isCode(line)) continue;
    const match = /^#{1,6}\s+(.+)$/.exec(line);
    if (!match) continue;
    const base = headingSlug(match[1] ?? "");
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    slugs.add(seen === 0 ? base : `${base}-${seen}`);
  }
  return slugs;
}

/** Strips inline backtick code spans from a single line without polynomial backtracking. */
function withoutInlineCode(line: string): string {
  let out = "";
  let i = 0;
  while (i < line.length) {
    if (line[i] !== "`") {
      out += line[i];
      i += 1;
      continue;
    }
    let ticks = 0;
    while (i + ticks < line.length && line[i + ticks] === "`") ticks += 1;
    const closer = line.indexOf("`".repeat(ticks), i + ticks);
    if (closer === -1) {
      out += line.slice(i);
      break;
    }
    i = closer + ticks;
  }
  return out;
}

/** Extracts relative markdown link targets (`[label](target)`), ignoring external URLs, code blocks, and inline code. */
function relativeLinks(markdown: string): string[] {
  const targets: string[] = [];
  const isCode = codeLines();
  for (const raw of markdown.split("\n")) {
    const line = raw.trimEnd();
    if (isCode(line)) continue;
    const plain = withoutInlineCode(line);
    let pos = 0;
    while (pos < plain.length) {
      const mid = plain.indexOf("](", pos);
      if (mid === -1) break;
      const open = plain.lastIndexOf("[", mid);
      const close = plain.indexOf(")", mid + 2);
      const hasInnerClose = open !== -1 && plain.indexOf("]", open + 1) !== mid;
      if (open !== -1 && !hasInnerClose && close !== -1 && (open === 0 || plain[open - 1] !== "!")) {
        const rawTarget =
          plain
            .slice(mid + 2, close)
            .trim()
            .split(/\s+/)[0] ?? "";
        const target = rawTarget.startsWith("<") && rawTarget.endsWith(">") ? rawTarget.slice(1, -1) : rawTarget;
        if (
          target.length > 0 &&
          !target.startsWith("http://") &&
          !target.startsWith("https://") &&
          !target.startsWith("mailto:")
        ) {
          targets.push(target);
        }
        pos = close + 1;
      } else {
        pos = mid + 2;
      }
    }
  }
  return targets;
}

/** Resolves a markdown link target from `fromRel` to a repo-relative POSIX path and optional anchor. */
function resolveLink(fromRel: string, target: string): { path: string; anchor?: string } {
  const hash = target.indexOf("#");
  const rawPath = hash === -1 ? target : target.slice(0, hash);
  const anchor = hash === -1 ? undefined : target.slice(hash + 1);
  if (rawPath.length === 0) return { path: fromRel, anchor };
  const resolved = resolve(ROOT, dirname(fromRel), rawPath);
  return { path: relative(ROOT, resolved).split(sep).join("/"), anchor };
}

/** Returns every ancestor `AGENTS.md` (from root down to `relPath`) that exists in `allAgents`. */
function ancestorChain(relPath: string, allAgents: Set<string>): string[] {
  const parts = relPath.split("/");
  const chain: string[] = [];
  if (allAgents.has("AGENTS.md")) chain.push("AGENTS.md");
  for (let i = 1; i < parts.length; i += 1) {
    const candidate = `${parts.slice(0, i).join("/")}/AGENTS.md`;
    if (allAgents.has(candidate)) chain.push(candidate);
  }
  return chain;
}

describe("the docs checks' Markdown reading", () => {
  it("skips headings and links in tilde, indented, and longer fences", () => {
    const markdown = [
      "# Kept",
      "~~~",
      "# In tildes",
      "[a](in-tildes.md)",
      "~~~",
      "   ```ts",
      "# In an indented fence",
      "[b](in-indented.md)",
      "   ```",
      "````",
      "```",
      "# Inside a longer fence",
      "[c](in-longer.md)",
      "````",
      "[d](kept.md)",
    ].join("\n");
    expect([...headingSlugs(markdown)]).toEqual(["kept"]);
    expect(relativeLinks(markdown)).toEqual(["kept.md"]);
  });

  it("doesn't take four spaces or a backtick fence's info string with a backtick for a fence", () => {
    const isCode = codeLines();
    expect(isCode("    ```")).toBe(false);
    expect(isCode("``` `x`")).toBe(false);
    expect(isCode("~~~ `x`")).toBe(true);
    expect(isCode("```")).toBe(true);
  });
});

describe("AGENTS.md and architecture/ docs", () => {
  it("keep every AGENTS.md and every root-to-nested chain within size limits", async () => {
    const agentsFiles = await walk(ROOT, (_rel, name) => name === "AGENTS.md");
    expect(agentsFiles).toContain("AGENTS.md");

    const sizes = new Map<string, number>();
    for (const rel of agentsFiles) {
      const content = await readFile(join(ROOT, rel), "utf8");
      sizes.set(rel, Buffer.byteLength(content, "utf8"));
    }

    const rootBytes = sizes.get("AGENTS.md") ?? 0;
    expect(
      rootBytes,
      `AGENTS.md is ${rootBytes} bytes (limit ${ROOT_MAX_BYTES}). Move detailed notes into architecture/*.md.`,
    ).toBeLessThanOrEqual(ROOT_MAX_BYTES);

    const allAgents = new Set(agentsFiles);
    for (const rel of agentsFiles) {
      if (rel === "AGENTS.md") continue;
      const bytes = sizes.get(rel) ?? 0;
      expect(
        bytes,
        `${rel} is ${bytes} bytes (limit ${NESTED_MAX_BYTES}). Keep package invariants compact and link architecture/*.md.`,
      ).toBeLessThanOrEqual(NESTED_MAX_BYTES);

      const chain = ancestorChain(rel, allAgents);
      const combined = chain.reduce((sum, path) => sum + (sizes.get(path) ?? 0), 0);
      expect(
        combined,
        `Combined AGENTS.md chain (${chain.join(" + ")}) is ${combined} bytes (limit ${COMBINED_MAX_BYTES}).`,
      ).toBeLessThanOrEqual(COMBINED_MAX_BYTES);
    }
  });

  it("never place contributor AGENTS.md files inside bundled templates or examples", async () => {
    const agentsFiles = await walk(ROOT, (_rel, name) => name === "AGENTS.md");
    const bundled = agentsFiles.filter((rel) => rel.startsWith("templates/") || rel.startsWith("examples/"));
    expect(bundled).toEqual([]);
  });

  it("wrap prose lines at 120 characters across AGENTS.md and architecture/ files", async () => {
    const docs = await walk(
      ROOT,
      (rel, name) => name === "AGENTS.md" || (rel.startsWith("architecture/") && name.endsWith(".md")),
    );
    expect(docs.length).toBeGreaterThan(1);

    const violations: string[] = [];
    for (const rel of docs) {
      const content = await readFile(join(ROOT, rel), "utf8");
      const isCode = codeLines();
      let inTurbo = false;
      const lines = content.split("\n");
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i] ?? "";
        if (line.startsWith("<!-- BEGIN:turborepo-agent-rules")) inTurbo = true;
        if (inTurbo) {
          if (line.startsWith("<!-- END:turborepo-agent-rules")) inTurbo = false;
          continue;
        }
        if (isCode(line) || line.startsWith("|")) continue;
        const chars = [...line].length;
        if (chars > MAX_PROSE_LINE_CHARS) {
          violations.push(`${rel}:${i + 1} (${chars} chars)`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("have no broken relative links or orphaned agent docs", async () => {
    const docs = await walk(
      ROOT,
      (rel, name) => name === "AGENTS.md" || (rel.startsWith("architecture/") && name.endsWith(".md")),
    );
    const slugCache = new Map<string, Set<string>>();
    const adjacency = new Map<string, Set<string>>();
    const broken: string[] = [];

    for (const rel of docs) {
      const content = await readFile(join(ROOT, rel), "utf8");
      slugCache.set(rel, headingSlugs(content));
      const targets = new Set<string>();
      adjacency.set(rel, targets);

      for (const link of relativeLinks(content)) {
        const { path: targetPath, anchor } = resolveLink(rel, link);
        if (targetPath === ".." || targetPath.startsWith("../")) {
          broken.push(`${rel} -> ${link} (escapes repository root)`);
          continue;
        }
        targets.add(targetPath);
        const targetAbs = join(ROOT, targetPath);
        const info = await stat(targetAbs).catch(() => null);
        if (!info) {
          broken.push(`${rel} -> ${link} (missing ${targetPath})`);
          continue;
        }
        if (anchor && info.isFile() && targetPath.endsWith(".md")) {
          let slugs = slugCache.get(targetPath);
          if (!slugs) {
            slugs = headingSlugs(await readFile(targetAbs, "utf8"));
            slugCache.set(targetPath, slugs);
          }
          if (!slugs.has(anchor)) {
            broken.push(`${rel} -> ${link} (missing #${anchor} in ${targetPath})`);
          }
        }
      }
    }
    expect(broken).toEqual([]);

    // Every nested AGENTS.md and every architecture/*.md file must be reachable from root AGENTS.md.
    const visited = new Set<string>(["AGENTS.md"]);
    const queue = ["AGENTS.md"];
    while (queue.length > 0) {
      const current = queue.shift() ?? "";
      for (const next of adjacency.get(current) ?? []) {
        if (!visited.has(next) && adjacency.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    const orphaned = docs.filter((rel) => !visited.has(rel));
    expect(orphaned).toEqual([]);
  });
});
