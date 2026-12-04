import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  CLOUDFLARE_DEPLOY_HOOK,
  cloudflareSetupFiles,
  cloudflareWorkersSetupFiles,
  outsideHost,
  WRANGLER_CONFIG,
  WRANGLER_VERSION,
} from "./cloudflare-setup.js";
import { allowsAdminAddress, hostsFor, planSite, type SiteFiles, siteFileText, workerName } from "./site-setup.js";

const CONFIG = `import { defineConfig } from "@goodfellow-cms/core";
// import { github } from "@goodfellow-cms/github";
// import { gitlab } from "@goodfellow-cms/gitlab";

export default defineConfig({
  // backend: github({ repo: "your-name/your-site" }),
  // backend: gitlab({ project: "your-name/your-site", clientId: "your-application-id" }),
});
`;

function template(next = false): SiteFiles {
  return new Map<string, string | Uint8Array>([
    ["package.json", JSON.stringify({ name: "template", dependencies: { "@goodfellow-cms/core": "workspace:*" } })],
    ["README.md", "# Site\n"],
    ["goodfellow.config.tsx", CONFIG],
    [".github/workflows/deploy.yml", "name: Deploy"],
    [".github/workflows/plugin-task.yml", "name: Plugin task"],
    [".gitlab-ci.yml", "pages:"],
    ["vercel.ts", "{}"],
    ...(next ? [["next.config.ts", "export default {};"] as [string, string]] : []),
  ]);
}

/** `wrangler.jsonc` without its comments, which JSON can't read. */
function wranglerSettings(text: string) {
  return JSON.parse(
    text
      .split("\n")
      .filter((line) => !line.startsWith("//"))
      .join("\n"),
  );
}

describe("a site on Cloudflare Workers", () => {
  it("gets wrangler.jsonc naming its Worker, Wrangler to deploy with, and the same nightly setup as Pages", async () => {
    const files = await planSite({
      template: template(),
      name: "St. Mary's Parish",
      versions: { "@goodfellow-cms/core": "1.2.3" },
      backend: { host: "github", repo: "someone/st-marys" },
      host: "cloudflare-workers",
      admin: "https://admin.example.org",
    });
    const settings = wranglerSettings(siteFileText(files.get(WRANGLER_CONFIG) ?? ""));
    expect(settings.name).toBe(workerName("St. Mary's Parish"));
    expect(settings.assets).toEqual({ directory: "dist", not_found_handling: "404-page" });
    // Only files: no Worker code of the site's own.
    expect(settings.main).toBeUndefined();
    const pkg = JSON.parse(siteFileText(files.get("package.json") ?? ""));
    expect(pkg.devDependencies).toEqual({ wrangler: WRANGLER_VERSION });
    expect([...files.keys()].filter((path) => /workflows|gitlab|vercel/.test(path)).sort()).toEqual([
      ".github/workflows/deploy.yml",
      ".github/workflows/plugin-task.yml",
      ".github/workflows/scheduled.yml",
    ]);
    const workflow = parse(siteFileText(files.get(".github/workflows/deploy.yml") ?? ""));
    expect(workflow.name).toBe("Update and rebuild on Cloudflare Workers");
    expect(workflow.jobs.rebuild.steps[0].env.HOOK).toBe(`\${{ secrets.${CLOUDFLARE_DEPLOY_HOOK} }}`);
    expect(workflow.jobs.rebuild.steps[0].run).toContain("the Worker's deploy hook");
    expect(siteFileText(files.get("goodfellow.config.tsx") ?? "")).toContain("admin.example.org");

    const next = await planSite({
      template: template(true),
      name: "site",
      versions: { "@goodfellow-cms/core": "1.2.3" },
      backend: { host: "gitlab", repo: "someone/site" },
      host: "cloudflare-workers",
    });
    expect(wranglerSettings(siteFileText(next.get(WRANGLER_CONFIG) ?? "")).assets.directory).toBe("out");
    expect(siteFileText(next.get(".gitlab-ci.yml") ?? "")).toContain("Cloudflare Workers builds and publishes");
  });

  it("is offered beside Cloudflare Pages wherever Pages is, and takes an admin address", () => {
    expect(hostsFor("github")).toContain("cloudflare-workers");
    expect(hostsFor("gitlab")).toContain("cloudflare-workers");
    expect(hostsFor("bitbucket")).not.toContain("cloudflare-workers");
    expect(allowsAdminAddress("cloudflare-workers")).toBe(true);
  });

  it("can't keep its content in a repository of its own yet", async () => {
    await expect(
      planSite({
        template: template(),
        name: "site",
        versions: { "@goodfellow-cms/core": "1.2.3" },
        backend: { host: "github", repo: "someone/site" },
        host: "cloudflare-workers",
        content: { repo: "someone/site-content", build: "content" },
      }),
    ).rejects.toThrow("Cloudflare Workers");
  });

  it("is told from Cloudflare Pages by its setup files, on GitHub and GitLab", async () => {
    for (const git of ["github", "gitlab"] as const) {
      const workers = cloudflareWorkersSetupFiles({ git, next: false, name: "site" });
      expect(await outsideHost(async (path) => workers.get(path))).toBe("cloudflare-workers");
      const pages = cloudflareSetupFiles({ git, next: false });
      expect(await outsideHost(async (path) => pages.get(path))).toBe("cloudflare-pages");
      // A Pages site can have a wrangler.jsonc of its own, for Pages Functions, and is still on Pages.
      const withWrangler = new Map([...pages, [WRANGLER_CONFIG, '{ "pages_build_output_dir": "dist" }']]);
      expect(await outsideHost(async (path) => withWrangler.get(path))).toBe("cloudflare-pages");
    }
    // A full-stack site's wrangler.jsonc, without the deploy hook's workflows, isn't taken for either.
    expect(await outsideHost(async (path) => (path === WRANGLER_CONFIG ? "{}" : undefined))).toBeUndefined();
  });

  it("deploys with the same Wrangler as the company example", async () => {
    const company = JSON.parse(
      await readFile(join(dirname(fileURLToPath(import.meta.url)), "../../../examples/company/package.json"), "utf8"),
    );
    expect(company.devDependencies?.wrangler ?? company.dependencies?.wrangler).toBe(WRANGLER_VERSION);
  });
});
