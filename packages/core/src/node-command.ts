import { existsSync } from "node:fs";
import { win32 } from "node:path";

// Starting other programs the same way on every computer. npm and npx are .cmd files on Windows, which Node starts
// only through cmd.exe, which reads `%…%`, `^`, `&`, line breaks, and quotes in ways no quoting holds against, so
// there they're run as their own scripts with this Node, without a shell.

/**
 * An argument as cmd.exe reads it: as it is where it's plain, and otherwise in double quotes, its own doubled.
 * cmd.exe still reads `%…%` and line breaks inside quotes, so `commandToRun()` never uses it for an argument
 * holding either: kept for callers that quote for cmd.exe themselves.
 */
export function cmdArgument(arg: string): string {
  return /^[\w@+:./\\-]+$/.test(arg) ? arg : `"${arg.replaceAll('"', '""')}"`;
}

/** Where to find npm's and npx's scripts, and this Node: given for tests, which run on any system. */
export interface CommandPlace {
  execPath?: string;
  env?: Readonly<Record<string, string | undefined>>;
  exists?: (path: string) => boolean;
}

/** What cmd.exe reads as more than text, even in quotes, which no argument it's given may hold. */
const CMD_SPECIAL = /[%!^&|<>"\r\n\0]/;

/**
 * What to give `spawn()` or `execFile()` to run `command` with `args`: every program without a shell, so no
 * argument is read twice. On Windows, npm and npx (`npm.cmd`, `npx.cmd`) are their own scripts,
 * `npm-cli.js` and `npx-cli.js`, run by this Node: npm's own (`npm_execpath`, where npm started this) or the one
 * installed beside Node. Only where neither is there are they run through cmd.exe, and then any argument cmd.exe
 * would read as more than text is refused, rather than quoted.
 */
export function commandToRun(
  command: string,
  args: readonly string[],
  platform: NodeJS.Platform = process.platform,
  place: CommandPlace = {},
): { file: string; args: string[]; shell: boolean } {
  const name = command.replace(/\.cmd$/i, "");
  if (platform !== "win32" || (name !== "npm" && name !== "npx"))
    return { file: command, args: [...args], shell: false };
  const execPath = place.execPath ?? process.execPath;
  const env = place.env ?? process.env;
  const exists = place.exists ?? existsSync;
  const script = `${name}-cli.js`;
  const own = env.npm_execpath;
  const candidates = [
    ...(own && /[\\/]npm-cli\.js$/i.test(own) ? [win32.join(win32.dirname(own), script)] : []),
    win32.join(win32.dirname(execPath), "node_modules", "npm", "bin", script),
  ];
  const cli = candidates.find((path) => exists(path));
  if (cli) return { file: execPath, args: [cli, ...args], shell: false };
  const special = args.find((arg) => CMD_SPECIAL.test(arg));
  if (special !== undefined) {
    throw new Error(
      `${name} can't be run with ${JSON.stringify(special)}: npm's own scripts weren't found beside Node.`,
    );
  }
  return { file: [`${name}.cmd`, ...args.map(cmdArgument)].join(" "), args: [], shell: true };
}
