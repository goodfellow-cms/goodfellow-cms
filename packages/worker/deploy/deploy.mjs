// Deploys the sign-in service, telling it the name it's deployed under, which its setup page (/setup)
// uses to find it in your Cloudflare account and save its settings there. Cloudflare runs this as
// the deploy command each time this repository changes.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const { name } = JSON.parse(readFileSync(new URL("./wrangler.json", import.meta.url), "utf8"));
if (typeof name !== "string" || !/^[a-z0-9-]+$/.test(name))
  throw new Error(`wrangler.json's name, ${name}, isn't a Worker's name.`);
// Wrangler's own script, run with this Node, so no shell reads the arguments on any system.
const wranglerPackage = createRequire(import.meta.url).resolve("wrangler/package.json");
const wrangler = join(dirname(wranglerPackage), JSON.parse(readFileSync(wranglerPackage, "utf8")).bin.wrangler);
// And a value of its own, which the setup page looks for, so a worker of the same name elsewhere isn't taken for it.
const id = randomBytes(16).toString("hex");
const result = spawnSync(
  process.execPath,
  [wrangler, "deploy", "--var", `WORKER_NAME:${name}`, "--var", `WORKER_ID:${id}`],
  { stdio: "inherit" },
);
process.exit(result.status ?? 1);
