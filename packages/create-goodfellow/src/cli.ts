import { readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { formatWordPressImport, importWordPress } from "@goodfellow-cms/core/node";
import { WordPressReadError } from "@goodfellow-cms/core/wordpress";
import { gitLines } from "./git-lines.js";
import {
  allowsAdminAddress,
  type Backend,
  BLOCK_CHOICES,
  type BlockChoice,
  type BrokerHost,
  brokerDomainMessage,
  brokerDomainProblem,
  brokerHostsFor,
  CONTENT_BUILDS,
  CONTENT_REPOSITORY_DIR,
  type CommitResult,
  type ContentBuild,
  commitAll,
  contentBuildsFor,
  contentRepositoryDir,
  findPlugin,
  type GitResult,
  HOSTS,
  type Host,
  hostsFor,
  initGitRepository,
  installPackages,
  parseRepo,
  pluginAsks,
  printable,
  ScaffoldError,
  type SeparateContent,
  scaffold,
  scaffoldBroker,
  TEMPLATES,
  type TemplateName,
} from "./scaffold.js";
import { type Choice, select } from "./select.js";
import { createServerSite, isInteractive, serverOptionProblem } from "./server-cli.js";

const HELP = `Creates a new Goodfellow site.

Usage: npm create goodfellow@latest [folder] -- [options]

Options:
  --template <name>   starter (the default), parish, or next for a Next.js site
  --github <repo>     The GitHub repository the site will be stored in, such as your-name/your-site
  --gitlab <project>  The GitLab project the site will be stored in, such as your-group/your-site
  --bitbucket <repo>  The Bitbucket repository the site will be stored in, such as your-workspace/your-site,
                      which Vercel builds, with Bitbucket Pipelines for its updates
  --host <host>       github-pages, gitlab-pages, cloudflare-pages, cloudflare-workers, netlify, or vercel.
                      Keeps only that host's setup files (for Cloudflare and Netlify, a nightly update and
                      rebuild, and for Cloudflare Workers its wrangler.jsonc)
  --content <repo>    Keeps the site's content in a repository of its own, such as
                      your-name/your-site-content; --github or --gitlab is then the code's
  --build <where>     With --content on Vercel: content (the default) or code, the
                      repository Vercel builds the site from
  --blocks <choice>   recommended (the default) to add the recommended blocks, or built-in for Goodfellow's own only
  --admin <address>   An admin address of its own for editors, such as https://admin.example.org,
                      where the host serves a site at more than one address (not GitHub Pages)
  --broker <host>     Also writes a sign-in page of its own, a token broker, into a folder beside
                      the site, for github-pages, gitlab-pages, cloudflare-pages, or vercel
  --broker-domain <d> The sign-in page's own domain, such as signin.example.org (needed on GitHub Pages)
  --plugin <name>     Installs a plugin, such as goodfellow-plugin-guestbook, as the admin panel's
                      Plugins screen would. Give it once for each plugin
  --wordpress <from>  Brings a WordPress site's pages, posts, menus, and media into the new site,
                      from its export file (Tools → Export) or its address
  --server cloudflare A full-stack site, whose editors sign in with the site's own accounts, on a
                      Cloudflare Worker with a D1 database. Its code and content are kept in GitHub
                      repositories of their own (--github and --content), and it offers to put the
                      site online with wrangler
  --url <address>     With --server: the site's address, such as https://www.example.org
  --no-install        Don't run npm install
  --no-git            Don't make the site a git repository, or commit it
  -y, --yes           Don't ask anything: use the options given, and defaults for the rest
  -h, --help          Show this help
`;

/** Bundled into the package when it's built: see scripts/bundle-templates.mjs. */
const templatesDir = fileURLToPath(new URL("../templates/", import.meta.url));

const HOST_NAMES = { github: "GitHub", gitlab: "GitLab", bitbucket: "Bitbucket" } as const;

/** What each host calls a repository, and an example of one. */
const REPO_WORDS = {
  github: { word: "repository", example: "your-name/your-site" },
  gitlab: { word: "project", example: "your-group/your-site" },
  bitbucket: { word: "repository", example: "your-workspace/your-site" },
} as const;

/** Asks one question. Each has its own interface, since menus read the terminal themselves in between. */
async function ask(question: string): Promise<string> {
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

/** A menu the arrow keys move through, or numbered choices where the output isn't a terminal. */
async function choose<T>(question: string, choices: Choice<T>[]): Promise<T> {
  stdout.write("\n");
  if (stdout.isTTY) return select(question, choices);
  stdout.write(`${question}\n`);
  choices.forEach((choice, index) => {
    stdout.write(`  ${index + 1}. ${choice.label}${choice.note ? `\n     ${choice.note}` : ""}\n`);
  });
  for (;;) {
    const answer = (await ask(`Choose 1-${choices.length} (1): `)).trim();
    const choice = choices[answer === "" ? 0 : Number(answer) - 1];
    if (choice) return choice.value;
  }
}

async function askRepo(host: Backend["host"]): Promise<string | undefined> {
  const { word, example } = REPO_WORDS[host];
  for (;;) {
    const answer = await ask(
      `\nThe ${HOST_NAMES[host]} ${word}, such as ${example} (leave empty if it doesn't exist yet): `,
    );
    if (answer.trim() === "") return undefined;
    const repo = parseRepo(host, answer);
    if (repo) return repo;
    stdout.write(`That doesn't look like a ${HOST_NAMES[host]} address. Type it as ${example}.\n`);
  }
}

function isTemplate(name: string): name is TemplateName {
  return Object.hasOwn(TEMPLATES, name);
}

function isHost(name: string): name is Host {
  return Object.hasOwn(HOSTS, name);
}

function backendFromOptions(given: Partial<Record<Backend["host"], string>>): Backend | undefined {
  const named = (Object.keys(REPO_WORDS) as Backend["host"][]).filter((host) => given[host] !== undefined);
  if (named.length > 1) throw new ScaffoldError("Choose one of --github, --gitlab, and --bitbucket, not several.");
  const [host] = named;
  if (!host) return undefined;
  const repo = parseRepo(host, given[host] as string);
  if (!repo) {
    const { word, example } = REPO_WORDS[host];
    throw new ScaffoldError(`--${host} takes a ${word} such as ${example}.`);
  }
  return { host, repo };
}

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      template: { type: "string" },
      github: { type: "string" },
      gitlab: { type: "string" },
      bitbucket: { type: "string" },
      host: { type: "string" },
      blocks: { type: "string" },
      content: { type: "string" },
      build: { type: "string" },
      wordpress: { type: "string" },
      plugin: { type: "string", multiple: true },
      admin: { type: "string" },
      broker: { type: "string" },
      "broker-domain": { type: "string" },
      server: { type: "string" },
      url: { type: "string" },
      "no-git": { type: "boolean" },
      "no-install": { type: "boolean" },
      yes: { type: "boolean", short: "y" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    stdout.write(HELP);
    return;
  }

  const optionProblem = serverOptionProblem(values);
  if (optionProblem) throw new ScaffoldError(optionProblem);
  if (values.server !== undefined) {
    await createServerSite(
      {
        server: values.server,
        folder: positionals[0],
        github: values.github,
        content: values.content,
        url: values.url,
        otherHost: values.gitlab ?? values.bitbucket,
        install: !values["no-install"],
        git: !values["no-git"],
        interactive: isInteractive(values.yes),
      },
      {
        ask,
        say: (text) => stdout.write(`${text}\n`),
        templatesDir,
        versions: JSON.parse(readFileSync(join(templatesDir, "versions.json"), "utf8")) as Record<string, string>,
      },
    );
    return;
  }

  let folder = positionals[0];
  let template = values.template;
  if (template !== undefined && !isTemplate(template)) {
    throw new ScaffoldError(`There's no template called "${template}". Choose ${Object.keys(TEMPLATES).join(" or ")}.`);
  }
  let backend = backendFromOptions({ github: values.github, gitlab: values.gitlab, bitbucket: values.bitbucket });
  let host: string | undefined = values.host;
  if (host !== undefined && !isHost(host)) {
    throw new ScaffoldError(`--host takes ${Object.keys(HOSTS).join(", ")}.`);
  }
  let blocks: string | undefined = values.blocks;
  if (blocks !== undefined && !(blocks in BLOCK_CHOICES)) {
    throw new ScaffoldError(`--blocks takes ${Object.keys(BLOCK_CHOICES).join(" or ")}.`);
  }
  let build = values.build;
  if (build !== undefined && !Object.hasOwn(CONTENT_BUILDS, build)) {
    throw new ScaffoldError(`--build takes ${Object.keys(CONTENT_BUILDS).join(" or ")}.`);
  }
  let contentRepo = values.content;
  let admin = values.admin;
  let broker: string | undefined = values.broker;
  // Checked as the question's answer is, by scaffoldBroker(), in the case browsers write it.
  let brokerDomain = values["broker-domain"] === undefined ? undefined : typedDomain(values["broker-domain"]);

  if (stdin.isTTY && !values.yes) {
    if (!folder) folder = (await ask("Folder for the new site (my-site): ")).trim() || "my-site";
    template ??= await choose(
      "Start from:",
      Object.entries(TEMPLATES).map(([value, { label, description }]) => ({
        value: value as TemplateName,
        label,
        note: description,
      })),
    );
    let storage = backend?.host;
    if (!backend) {
      storage = await choose<Backend["host"] | undefined>(
        "Where will the site be stored? Editors sign in there, and publishing saves to it.",
        [
          { value: "github", label: "GitHub" },
          { value: "gitlab", label: "GitLab" },
          { value: "bitbucket", label: "Bitbucket", note: "Built and put online by Vercel." },
          { value: undefined, label: "Not decided yet" },
        ],
      );
      const repo = storage && (await askRepo(storage));
      if (storage && repo) backend = { host: storage, repo };
    }
    // Vercel is the one host that builds sites stored on Bitbucket.
    host ??= storage === "bitbucket" ? "vercel" : await chooseHost(storage);
    // Netlify and Cloudflare Workers can't build from a content repository yet, so they aren't asked.
    if (backend && host && contentRepo === undefined && host !== "netlify" && host !== "cloudflare-workers") {
      const separate = await choose("Where should the site's content be kept?", [
        { value: false, label: "With the code", note: "One repository for everything." },
        {
          value: true,
          label: "In a repository of its own",
          note: "Editors can change the content but never the code. For organizations with a developer.",
        },
      ]);
      if (separate) contentRepo = await askContentRepo(backend);
    }
    if (contentRepo !== undefined && host && build === undefined && contentBuildsFor(host as Host).length > 1) {
      build = await choose(
        `Which repository should ${HOSTS[host as Host].label} build the site from?`,
        contentBuildsFor(host as Host)
          .toReversed()
          .map((value) => ({ value, label: CONTENT_BUILDS[value].label, note: CONTENT_BUILDS[value].description })),
      );
    }
    if (backend && admin === undefined && broker === undefined) {
      const signIn = await chooseSignIn(backend, host as Host | undefined, await hasDomain());
      if (signIn === "admin") admin = await askAddress("The admin address, such as https://admin.example.org: ");
      if (signIn === "broker") {
        broker = await choose(
          "Where should the sign-in page be put online?",
          brokerHostsFor(backend.host).map((value) => ({ value, label: BROKER_HOSTS[value] })),
        );
        if (broker === "github-pages") brokerDomain = await askDomain();
      }
    }
    blocks ??= await choose(
      "Which blocks should the editor offer to start with?",
      Object.entries(BLOCK_CHOICES).map(([value, { label, description }]) => ({
        value: value as BlockChoice,
        label,
        note: description,
      })),
    );
  }

  if (!folder) {
    throw new ScaffoldError("Say which folder to create the site in, such as: npm create goodfellow@latest my-site");
  }
  if (backend?.host === "bitbucket") host ??= "vercel";
  if (host && backend && !hostsFor(backend.host).includes(host as Host)) {
    throw new ScaffoldError(`${HOSTS[host as Host].label} can't serve a site stored on ${HOST_NAMES[backend.host]}.`);
  }

  const content = contentRepo === undefined ? undefined : separateContent(contentRepo, build, backend, host);
  if (admin !== undefined && !allowsAdminAddress(host as Host | undefined)) {
    throw new ScaffoldError(
      "An admin address needs a host that serves a site at more than one address (--host gitlab-pages, cloudflare-pages, cloudflare-workers, netlify, or vercel). On a host of your own choosing, add it once the site is online with goodfellow admin add.",
    );
  }
  if (broker !== undefined) {
    if (!backend) {
      throw new ScaffoldError("A sign-in page needs the site's repository (--github, --gitlab, or --bitbucket).");
    }
    if (!brokerHostsFor(backend.host).includes(broker as BrokerHost)) {
      throw new ScaffoldError(
        `--broker takes ${brokerHostsFor(backend.host).join(", ")} for a site on ${HOST_NAMES[backend.host]}.`,
      );
    }
    // Before anything is written, so a domain that can't be used leaves no half-made site to start again over.
    const problem = brokerDomain === undefined ? undefined : brokerDomainProblem(brokerDomain);
    if (problem) throw new ScaffoldError(brokerDomainMessage(problem));
  }

  const target = resolve(folder);
  const versions = JSON.parse(readFileSync(join(templatesDir, "versions.json"), "utf8")) as Record<string, string>;
  const plugins = [];
  for (const name of values.plugin ?? []) {
    const plugin = await findPlugin(name, versions["@goodfellow-cms/core"] ?? "");
    stdout.write(`\n${printable(plugin.manifest.title)} (${name} ${plugin.release.version}) asks to:\n`);
    for (const line of pluginAsks(plugin)) stdout.write(`  - ${line}\n`);
    // Installing records what it asks as approved, so someone at a terminal says so first; --yes and scripts, which
    // named it themselves, approve it by naming it.
    if (stdin.isTTY && !values.yes) {
      const install = await choose(`Install ${printable(plugin.manifest.title)}?`, [
        { value: true, label: "Yes, install it" },
        { value: false, label: "No, leave it out" },
      ]);
      if (!install) continue;
    }
    plugins.push(plugin);
  }
  await scaffold({
    template: join(templatesDir, template ?? "starter"),
    target,
    versions,
    ...(backend && { backend }),
    ...(host && { host: host as Host }),
    ...((blocks ?? "recommended") === "recommended" && { registryDir: join(templatesDir, "registry") }),
    ...(content && { content }),
    ...(admin && { admin }),
    ...(plugins.length > 0 && { plugins }),
  });
  const brokerTarget = broker && backend ? `${target}-signin` : undefined;
  if (brokerTarget && backend) {
    await scaffoldBroker({
      release: join(templatesDir, "broker"),
      target: brokerTarget,
      backend,
      host: broker as BrokerHost,
      ...(brokerDomain !== undefined && { domain: brokerDomain }),
      ...(content && { content }),
    });
  }

  // The content repository first: inside the code's repository, git would count it as part of it.
  const contentDir = contentRepositoryDir(target);
  // Imported before the first commit, so the site starts with the WordPress site's content.
  let imported: string[] = [];
  if (values.wordpress) {
    stdout.write("\nImporting the WordPress site...\n");
    try {
      imported = formatWordPressImport(await importWordPress(content ? contentDir : target, values.wordpress)).split(
        "\n",
      );
    } catch (error) {
      if (!(error instanceof WordPressReadError)) throw error;
      imported = [`The WordPress site couldn't be imported: ${error.message}`];
    }
  }
  const contentGit =
    content && backend && !values["no-git"]
      ? initGitRepository(contentDir, { host: backend.host, repo: content.repo })
      : undefined;
  const contentCommit = contentGit?.created ? commitAll(contentDir, "Create the site's content") : undefined;
  const brokerGit = brokerTarget && !values["no-git"] ? initGitRepository(brokerTarget) : undefined;
  const brokerCommit = brokerGit?.created && brokerTarget ? commitAll(brokerTarget, "Add the sign-in page") : undefined;
  const git = values["no-git"] ? undefined : initGitRepository(target, backend);
  let installed = false;
  if (!values["no-install"]) {
    stdout.write("\nInstalling the site's packages with npm...\n\n");
    installed = installPackages(target);
  }
  // The first commit includes package-lock.json, which the deploy setups need, so it waits for npm install.
  const commit: CommitResult | undefined =
    git?.created && (installed || values["no-install"]) ? commitAll(target, "Create the site") : undefined;

  const where = relative(process.cwd(), target) || ".";
  const cd = where === "." ? [] : [`  cd ${/\s/.test(where) ? JSON.stringify(where) : where}`];
  const lines = [
    "",
    `Created a new site in ${where}.`,
    ...(git ? gitLines(git, commit, installed) : []),
    ...(content ? contentLines(content, contentGit, contentCommit) : []),
    ...(admin
      ? [
          content
            ? `Editors will sign in at ${admin} once "npx ${template === "next" ? "goodfellow-next" : "goodfellow"} admin check" has checked it: see README.md.`
            : `Editors will sign in at ${admin} once the Domain screen has checked it: see README.md.`,
        ]
      : []),
    ...(brokerTarget
      ? [
          `Its sign-in page is in ${relative(process.cwd(), brokerTarget)}${brokerCommit === "committed" ? ", a git repository with everything in its first commit" : ""}. Push it to a repository of its own and put it online as its README says, then set its address on Site Settings → Security.`,
        ]
      : []),
    ...(imported.length > 0 ? ["", ...imported] : []),
    ...(!installed && !values["no-install"]
      ? ["npm install didn't finish, so run it again in the site's folder."]
      : []),
    "",
    "Next:",
    ...cd,
    ...(installed ? [] : ["  npm install"]),
    "  npm run dev",
    "",
    "Then open http://localhost:4321/admin to start editing. README.md explains how to put the site online.",
  ];
  if (!backend) {
    lines.push("Before you do, say where the site is stored in goodfellow.config.tsx; README.md shows how.");
  }
  stdout.write(`${lines.join("\n")}\n`);
}

/** Asks for the content repository, offering the code's with `-content` after it. */
async function askContentRepo(backend: Backend): Promise<string> {
  const suggested = `${backend.repo}-content`;
  for (;;) {
    const answer = (
      await ask(`\nThe ${HOST_NAMES[backend.host]} ${REPO_WORDS[backend.host].word} for the content (${suggested}): `)
    ).trim();
    if (answer === "") return suggested;
    const repo = parseRepo(backend.host, answer);
    if (repo && repo !== backend.repo) return repo;
    stdout.write(
      repo
        ? "The content needs a repository of its own, not the code's.\n"
        : `That doesn't look like a ${HOST_NAMES[backend.host]} address. Type it as ${suggested}.\n`,
    );
  }
}

/** The content repository as the options or answers gave it, checked against the rest. */
function separateContent(
  repo: string,
  build: string | undefined,
  backend: Backend | undefined,
  host: string | undefined,
): SeparateContent {
  if (!backend || !host) {
    throw new ScaffoldError(
      "Keeping the content in a repository of its own needs the code's repository (--github, --gitlab, or --bitbucket) and a host (--host).",
    );
  }
  if (host === "netlify") {
    throw new ScaffoldError("Keeping the content in a repository of its own isn't possible on Netlify yet.");
  }
  if (host === "cloudflare-workers") {
    throw new ScaffoldError("Keeping the content in a repository of its own isn't possible on Cloudflare Workers yet.");
  }
  const parsed = parseRepo(backend.host, repo);
  if (!parsed || parsed === backend.repo) {
    throw new ScaffoldError(
      "--content takes a repository of its own for the content, such as your-name/your-site-content.",
    );
  }
  const builds = contentBuildsFor(host as Host);
  const chosen = (build ?? builds.at(-1)) as ContentBuild;
  if (!builds.includes(chosen)) {
    throw new ScaffoldError(`${HOSTS[host as Host].label} can only build the site from the content repository.`);
  }
  return { repo: parsed, build: chosen };
}

/** Where the content went, and what's left to do with it. */
function contentLines(
  content: SeparateContent,
  git: GitResult | undefined,
  commit: CommitResult | undefined,
): string[] {
  const lines = [
    `Its content is in ${CONTENT_REPOSITORY_DIR}/, which content/ and public/media/ link to: a repository of its own for ${content.repo}, which the site's repository ignores.`,
  ];
  if (git?.created && commit === "committed")
    lines.push(`${CONTENT_REPOSITORY_DIR}/ has its content in its first commit.`);
  else if (git?.created) lines.push(`Commit everything in ${CONTENT_REPOSITORY_DIR}/ as well.`);
  lines.push("Push both repositories. README.md says what each needs to build the site.");
  return lines;
}

const BROKER_HOSTS: Record<BrokerHost, string> = {
  "github-pages": "GitHub Pages, at a domain of yours",
  "gitlab-pages": "GitLab Pages, at an address GitLab gives it",
  "cloudflare-pages": "Cloudflare Pages",
  vercel: "Vercel",
};

async function hasDomain(): Promise<boolean> {
  return choose("Do you have a domain for this site, such as example.org?", [
    { value: false, label: "No, or not yet" },
    { value: true, label: "Yes" },
  ]);
}

/**
 * Where editors will sign in: the admin panel itself, an admin address, or a
 * token broker. With a domain, and a host that can serve one, the admin address
 * comes first, so it's the default; otherwise the sign-in page is recommended.
 */
async function chooseSignIn(
  backend: Backend,
  host: Host | undefined,
  domain: boolean,
): Promise<"site" | "admin" | "broker"> {
  const admin = domain && allowsAdminAddress(host);
  const site: Choice<"site"> = {
    value: "site",
    label: "In the admin panel, at the site's address",
    note: "The simplest, but the least safe: their sign-in is kept where the site's own pages could reach it.",
  };
  const broker: Choice<"broker"> = {
    value: "broker",
    label: `At a sign-in page of its own (a token broker)${admin ? "" : ", recommended"}`,
    note: `A second repository, put online at an address of its own${backend.host === "gitlab" ? ", which GitLab Pages gives it" : ""}. Keeps sign-ins where nothing on the site can reach them.`,
  };
  return choose<"site" | "admin" | "broker">(
    "Where will editors sign in?",
    admin
      ? [
          {
            value: "admin",
            label: "At an admin address of its own, recommended",
            note: "Such as admin.example.org, on your domain: the site's pages can't reach their sign-in there.",
          },
          broker,
          site,
        ]
      : [site, broker],
  );
}

async function askAddress(question: string): Promise<string> {
  for (;;) {
    const answer = (await ask(`\n${question}`)).trim().replace(/\/+$/, "");
    if (/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(answer)) return answer;
    stdout.write("Type it as https:// and the domain, with nothing after it.\n");
  }
}

/** A domain as someone typed it, in the case browsers write it, without the dot that may end it. */
function typedDomain(text: string): string {
  return text.trim().toLowerCase().replace(/\.$/, "");
}

async function askDomain(): Promise<string> {
  for (;;) {
    const answer = typedDomain(await ask("\nThe sign-in page's own domain, such as signin.example.org: "));
    const problem = brokerDomainProblem(answer);
    if (!problem) return answer;
    stdout.write(`${brokerDomainMessage(problem)}\n`);
  }
}

async function chooseHost(storage: Backend["host"] | undefined): Promise<Host | undefined> {
  stdout.write(
    "\nEach host's free plan has its own rules about business use. Check them if the site is for a business,",
  );
  stdout.write("\nsells anything, shows ads, or anyone is paid to build or look after it.\n");
  return choose<Host | undefined>("Where will the site be hosted?", [
    ...hostsFor(storage).map((value) => ({ value, label: HOSTS[value].label, note: HOSTS[value].note })),
    { value: undefined, label: "Not decided yet", note: "Keeps the setup files for every host." },
  ]);
}

main().catch((error: unknown) => {
  if ((error as { code?: string }).code === "ABORT_ERR") process.exit(130);
  console.error(error instanceof ScaffoldError ? error.message : error);
  process.exit(1);
});
