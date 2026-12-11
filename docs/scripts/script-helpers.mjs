// What the docs' build scripts share, with no imports but Node's own, so it runs before any package is built and is
// tested on its own (script-helpers.test.mjs).
import { isAbsolute, join, relative, resolve, sep } from "node:path";

/** An argument as cmd.exe reads it back as one, as `cmdArgument()` in @goodfellow-cms/core/node writes it. */
function cmdArgument(arg) {
  return /^[\w@+=:,./\\-]+$/.test(arg) ? arg : `"${arg.replaceAll('"', '""')}"`;
}

/**
 * What to give `execFileSync()` to run `command` with `args`, as `commandToRun()` in @goodfellow-cms/core/node does:
 * on Windows, npm and npx (`npm.cmd`, `npx.cmd`) as one quoted line through cmd.exe, and every other program, Node
 * included, without a shell, so no argument is read twice. cmd.exe still reads `%…%`, `!`, and line breaks inside
 * quotes, so an argument holding any of them is refused there rather than changed.
 */
export function commandToRun(command, args, platform = process.platform) {
  const name = command.replace(/\.cmd$/i, "");
  if (platform !== "win32" || (name !== "npm" && name !== "npx"))
    return { file: command, args: [...args], shell: false };
  const read = args.find((arg) => /[%!\r\n\0]/.test(arg));
  if (read !== undefined) throw new Error(`cmd.exe would change this argument to ${name}: ${JSON.stringify(read)}`);
  return { file: [`${name}.cmd`, ...args.map(cmdArgument)].join(" "), args: [], shell: true };
}

/**
 * The file in `root` a request's address names under `prefix`, as a static host would serve it, or `undefined` for
 * an address outside `prefix`, one whose escapes can't be read, or one that leads out of `root`, a folder beside it
 * whose name starts the same included.
 */
export function servedPath(root, prefix, url) {
  let path;
  try {
    path = decodeURIComponent(new URL(url ?? "/", "http://localhost").pathname);
  } catch {
    return undefined;
  }
  if (!path.startsWith(`${prefix}/`) || path.includes("\0")) return undefined;
  const folder = resolve(root);
  const file = join(folder, path.slice(prefix.length));
  const inside = relative(folder, file);
  if (inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) return undefined;
  return file;
}
