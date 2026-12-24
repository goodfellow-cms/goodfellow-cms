/**
 * The token broker's page: signs editors in to the site's git host, keeps the
 * sign-in and their AI keys in its own storage, and shows the site's admin
 * panel in a frame, whose every call to the git host it makes itself
 * (`serveBackend()`). It asks the editor, in its own part of the page, before
 * publishing anything the admin panel's frame shouldn't decide alone.
 */
import { PROVIDERS, type ProviderId, type ServerKeys } from "@goodfellow-cms/ai";
import {
  adminOrigin,
  BROKER_CONNECT_MESSAGE,
  BROKER_READY_MESSAGE,
  type BrokerAccount,
  BrokerRefusedError,
  type BrokerServiceRequest,
  brokerAiAnswers,
  configAdmin,
  type GitBackend,
  type GitHost,
  type HostSource,
  type PluginManifest,
  serveBackend,
} from "@goodfellow-cms/core";
import { brokerAi } from "./ai.js";
import { holdAnswers } from "./hold.js";
import { type BrokerDecision, type BrokerQuestion, decide } from "./policy.js";
import { adminRoute } from "./route.js";
import { type StringKey, t } from "./strings.js";

/** How each of the policy's refusals reaches the admin panel: its problem and its words, for every reason there is. */
const REFUSALS: Record<
  Extract<BrokerDecision, { action: "refuse" }>["reason"],
  [BrokerRefusedError["problem"], StringKey]
> = {
  limits: ["limits", "refusedLimits"],
  unknown: ["not-here", "refusedUnknown"],
  editor: ["not-here", "refusedEditor"],
  read: ["not-here", "refusedRead"],
  domain: ["not-here", "refusedDomain"],
  workflow: ["workflow", "refusedWorkflow"],
  plugins: ["not-here", "refusedPlugins"],
};

/**
 * A site the broker signs in to: as its config's backend makes it
 * (`GitHost.source`), and, where its owner sets one, the address its admin
 * panel is at, which the broker then frames and no other, whatever the site's
 * settings say, since editors can change those.
 */
export type BrokerSite = HostSource & { admin?: string };

/** `broker.json`, beside the page: the sites it signs in to. */
export interface BrokerConfig {
  sites: BrokerSite[];
}

/** How the broker makes each git host it knows. */
export type HostLoaders = Record<string, () => Promise<Record<string, unknown>>>;

const ROUTE_KEY = "goodfellow:broker:route";
/** The admin panel's address each site was last shown from, by the site's name. */
const SHOWN_KEY = "goodfellow:broker:shown";
const AI_KEY = "goodfellow:broker:ai";
const CONFIG_FILE = "goodfellow.config.tsx";

/** The services the broker keeps keys for: those whose API has one address, as the assistant asks them. */
const AI_SERVICES = (Object.keys(PROVIDERS) as ProviderId[]).filter(
  (id) => id !== "custom" && id !== "manual" && (id === "anthropic" || PROVIDERS[id].baseUrl),
);

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

/** Which plugin's task a question is about, so allowing it once covers its later runs. */
function taskKey(question: { plugin: string; task: string }): string {
  return JSON.stringify([question.plugin, question.task]);
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The site's name in its host's options, such as `parish/site`. */
function siteName(source: HostSource): string {
  const { repo, project } = source.options as { repo?: unknown; project?: unknown };
  return typeof repo === "string" ? repo : typeof project === "string" ? project : source.package;
}

/** The broker's AI keys, from wherever the editor chose to keep them. */
function loadKeys(): ServerKeys {
  for (const storage of [sessionStorage, localStorage]) {
    try {
      const saved = storage.getItem(AI_KEY);
      if (saved) return JSON.parse(saved) as ServerKeys;
    } catch {
      // Storage that can't be read keeps nothing.
    }
  }
  return {};
}

function saveKeys(keys: ServerKeys, remember: boolean): void {
  forgetKeys();
  (remember ? localStorage : sessionStorage).setItem(AI_KEY, JSON.stringify(keys));
}

/** The origin a site's admin panel was last shown from, if this browser has shown it. */
function shownOrigin(site: string): string | undefined {
  try {
    const shown = JSON.parse(localStorage.getItem(SHOWN_KEY) ?? "{}") as Record<string, unknown>;
    const origin = shown[site];
    return typeof origin === "string" ? origin : undefined;
  } catch {
    return undefined;
  }
}

function rememberShown(site: string, origin: string): void {
  try {
    const shown = JSON.parse(localStorage.getItem(SHOWN_KEY) ?? "{}") as Record<string, unknown>;
    localStorage.setItem(SHOWN_KEY, JSON.stringify({ ...shown, [site]: origin }));
  } catch {
    // A browser that keeps nothing asks each time the address changes within a visit only.
  }
}

/** The origin of a broker.json's `admin`, or `undefined` where it has none or it isn't an address. */
function pinnedOrigin(site: BrokerSite): string | undefined {
  if (typeof site.admin !== "string") return undefined;
  try {
    return new URL(site.admin).origin;
  } catch {
    return "null";
  }
}

function forgetKeys(): void {
  sessionStorage.removeItem(AI_KEY);
  localStorage.removeItem(AI_KEY);
}

/** Where the admin panel is, for a site: its admin address once checked, or the Site address's `admin/`. */
async function adminLocation(backend: GitBackend): Promise<{ url: string; siteUrl: string } | { problem: StringKey }> {
  const revision = await backend.revision();
  const settings = JSON.parse((await backend.read("content/site.json")) ?? "{}") as { url?: unknown };
  if (typeof settings.url !== "string" || !settings.url) return { problem: "noSiteAddress" };
  let site: URL;
  try {
    site = new URL(settings.url.replace(/\/?$/, "/"));
  } catch {
    return { problem: "badSiteAddress" };
  }
  const local = site.hostname === "localhost" || site.hostname === "127.0.0.1";
  if (site.protocol !== "https:" && !(site.protocol === "http:" && local)) return { problem: "badSiteAddress" };
  // A repository of content only has no config: its admin panel is at the Site address.
  const config = await backend.readAt(CONFIG_FILE, revision).catch(() => undefined);
  const admin = config ? configAdmin(config) : undefined;
  const origin = admin?.checked ? adminOrigin(admin) : undefined;
  return { url: `${origin ?? site.origin}${site.pathname}admin/`, siteUrl: settings.url };
}

export interface StartOptions {
  root: HTMLElement;
  config: BrokerConfig | undefined;
  hosts: HostLoaders;
}

/** Starts the broker's page in `root`. */
export async function startBroker({ root, config, hosts }: StartOptions): Promise<void> {
  document.title = t("title");
  const show = (...children: (Node | string)[]) => root.replaceChildren(...children);

  // Never under someone else's pointer: a page around it could trick the editor into publishing.
  if (window.top !== window) {
    show(element("p", { class: "broker-note" }, t("framed")));
    return;
  }
  const wanted = new URLSearchParams(location.search).get("site");
  const source = config?.sites.find((site) => !wanted || siteName(site) === wanted) ?? config?.sites[0];
  const load = source && Object.hasOwn(hosts, source.package) ? hosts[source.package] : undefined;
  const make = load && (await load())[source?.export ?? ""];
  if (!source || typeof make !== "function") {
    show(element("p", { class: "broker-note" }, t("noConfig")));
    return;
  }
  const host = (make as (options: Record<string, unknown>) => GitHost)(source.options);
  // An address the editor opened, such as a link to a page in the admin panel, or the screen they were on.
  const keepRoute = () => {
    const route = adminRoute(location.hash);
    if (route) sessionStorage.setItem(ROUTE_KEY, route);
  };
  keepRoute();
  window.addEventListener("hashchange", keepRoute);

  /** The last question asked, which the next one waits for. */
  let lastDialog: Promise<unknown> = Promise.resolve();

  show(element("p", { class: "broker-note" }, t("loading")));
  let backend: GitBackend | null = null;
  let failure: unknown;
  try {
    backend = await host.restore();
  } catch (error) {
    failure = error;
  }
  if (backend) await showAdmin(backend);
  else showSignIn(failure);

  function showSignIn(error?: unknown) {
    const form = element("form", { class: "broker-sign-in" });
    const remember = element("input", { type: "checkbox", id: "broker-remember" });
    const token = element("input", { type: "password", id: "broker-token", autocomplete: "off" });
    const problem = element("p", { class: "broker-error", role: "alert" });
    if (error !== undefined) problem.textContent = t("signInError", { message: message(error) });
    const signIn = element("button", { type: "submit" }, t("signInButton"));
    const finish = async (attempt: () => Promise<GitBackend>) => {
      signIn.disabled = true;
      problem.textContent = t("signingIn");
      try {
        await showAdmin(await attempt());
      } catch (caught) {
        problem.textContent = t("signInError", { message: message(caught) });
        signIn.disabled = false;
      }
    };
    form.append(
      element("h1", {}, t("signInTitle", { site: siteName(source as HostSource) })),
      element("p", {}, t("signInIntro")),
      problem,
    );
    if (host.canRedirect) {
      const redirect = element(
        "button",
        { type: "button", class: "broker-primary" },
        t("signInRedirect", { host: host.name }),
      );
      redirect.addEventListener(
        "click",
        () =>
          void host.startRedirect(remember.checked).catch((caught: unknown) => {
            problem.textContent = t("signInError", { message: message(caught) });
          }),
      );
      form.append(element("div", {}, redirect));
    }
    if (host.tokenLinks) {
      const links = element("ul", {});
      for (const link of host.tokenLinks) {
        links.append(
          element("li", {}, element("a", { href: link.url, target: "_blank", rel: "noreferrer" }, link.url)),
        );
      }
      form.append(
        element("h2", {}, t("signInToken")),
        links,
        element("label", { for: "broker-token" }, t("tokenLabel")),
        token,
        element("label", { class: "broker-check" }, remember, ` ${t("remember")}`),
        element("div", {}, signIn),
      );
    }
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (token.value.trim()) void finish(() => host.signInWithToken(token.value.trim(), remember.checked));
    });
    show(form);
  }

  async function showAdmin(signedIn: GitBackend) {
    const where = await adminLocation(signedIn).catch((error: unknown) => ({ problem: "signInError" as const, error }));
    if ("problem" in where) {
      show(
        element(
          "p",
          { class: "broker-note", role: "alert" },
          t(where.problem, { address: "", message: "error" in where ? message(where.error) : "" }),
        ),
      );
      return;
    }
    const frameOrigin = new URL(where.url).origin;
    // Framed with allow-same-origin, a page at this page's own address could read its storage: the
    // sign-in and AI keys. Hosts that serve many sites at one address (`group.gitlab.io/…`) would allow it.
    if (frameOrigin === location.origin) {
      show(element("p", { class: "broker-note", role: "alert" }, t("sameOrigin", { address: frameOrigin })));
      return;
    }
    // Editors can change the site's settings on the git host, where this page never sees it, so the admin
    // panel is framed only at the address broker.json names, or, without one, a new address only once the
    // person here says so: the page it frames gets everything the sign-in can do.
    const name = siteName(source as HostSource);
    const pinned = pinnedOrigin(source as BrokerSite);
    if (pinned !== undefined && pinned !== frameOrigin) {
      show(
        element("p", { class: "broker-note", role: "alert" }, t("pinnedElsewhere", { address: frameOrigin, pinned })),
      );
      return;
    }
    const shown = shownOrigin(name);
    if (pinned === undefined && shown !== undefined && shown !== frameOrigin) {
      const goOn = element(
        "button",
        { type: "button", class: "broker-primary" },
        t("movedGoOn", { address: frameOrigin }),
      );
      const leave = element("button", { type: "button" }, t("signOut"));
      goOn.addEventListener("click", () => {
        rememberShown(name, frameOrigin);
        void showAdmin(signedIn);
      });
      leave.addEventListener("click", () => {
        signedIn.signOut();
        forgetKeys();
        sessionStorage.removeItem(ROUTE_KEY);
        showSignIn();
      });
      show(
        element(
          "div",
          { class: "broker-sign-in", role: "alertdialog", "aria-labelledby": "broker-moved" },
          element("h1", { id: "broker-moved" }, t("movedTitle")),
          element("p", {}, t("moved", { address: frameOrigin, pinned: shown })),
          element("div", {}, goOn, " ", leave),
        ),
      );
      return;
    }
    rememberShown(name, frameOrigin);
    const route = sessionStorage.getItem(ROUTE_KEY) ?? "";
    const frame = element("iframe", {
      class: "broker-frame",
      title: t("adminFrame"),
      src: `${where.url}${adminRoute(route) ?? ""}`,
      // The admin panel runs at its own address, without leaving the broker or reaching the page it's in.
      sandbox:
        "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals",
      allow: "clipboard-write",
    });
    const signOut = () => {
      window.removeEventListener("message", onMessage);
      stop?.();
      signedIn.signOut();
      forgetKeys();
      sessionStorage.removeItem(ROUTE_KEY);
      showSignIn();
    };
    const aiButton = element("button", { type: "button" }, t("aiKeys"));
    aiButton.addEventListener("click", () => editKeys(() => frame.contentWindow?.location.replace(frame.src)));
    const signOutButton = element("button", { type: "button" }, t("signOut"));
    signOutButton.addEventListener("click", signOut);
    show(
      element(
        "header",
        { class: "broker-bar" },
        element("span", {}, t("signedInAs", { name: signedIn.user.name || signedIn.user.login })),
        // Where the admin panel shown below is, since a site's settings say where that is.
        element("span", { class: "broker-origin" }, t("showing", { address: frameOrigin })),
        aiButton,
        signOutButton,
      ),
      frame,
    );

    let stop: (() => void) | undefined;
    const allowedTasks = new Set<string>();
    const onMessage = (event: MessageEvent) => {
      // Only the admin panel, in this page's own frame, at its own address.
      if (event.source !== frame.contentWindow || event.origin !== frameOrigin) return;
      if ((event.data as { type?: unknown } | null)?.type !== BROKER_READY_MESSAGE) return;
      stop?.();
      const backendChannel = new MessageChannel();
      const services = new MessageChannel();
      stop = serveBackend(backendChannel.port1, signedIn, {
        async check(call) {
          const decision = await decide(call, where.siteUrl, signedIn);
          if (decision.action === "refuse") {
            const [problem, key] = REFUSALS[decision.reason];
            throw new BrokerRefusedError(problem, t(key, { paths: decision.paths.join(", ") }));
          }
          if (decision.action !== "ask") return decision.args ? { args: decision.args } : undefined;
          // A plugin's task, once allowed, runs again unasked while this page is open, as uploads to storage do.
          const questions = decision.questions.filter(
            (question) => question.kind !== "task" || !allowedTasks.has(taskKey(question)),
          );
          if (questions.length > 0 && !(await confirm(questions))) {
            throw new BrokerRefusedError("declined", t("declined"));
          }
          for (const question of questions) if (question.kind === "task") allowedTasks.add(taskKey(question));
          // What was asked about, such as the editor the site's list gives, is what's done.
          return decision.args ? { args: decision.args } : undefined;
        },
        extra: {
          signOut,
          "ownerAccess.requestToken": () => askOwnerToken(signedIn),
          "comments.access.requestToken": () => askCommentsToken(signedIn),
        },
      });
      const answer = serviceAnswers(services.port1);
      services.port1.onmessage = (serviceEvent) => answer(serviceEvent.data);
      const account: BrokerAccount = {
        hostName: host.name,
        redirectAddressesListed: host.canRedirect && host.redirectAddressesListed === true,
        aiServices: Object.keys(loadKeys()),
      };
      frame.contentWindow?.postMessage({ type: BROKER_CONNECT_MESSAGE, account }, frameOrigin, [
        backendChannel.port2,
        services.port2,
      ]);
    };
    window.addEventListener("message", onMessage);
  }

  /** Answers the admin panel's second port: AI requests, sent on with this page's keys, and the screen it shows. */
  function serviceAnswers(port: MessagePort): (request: BrokerServiceRequest | undefined) => void {
    const ai = brokerAiAnswers(port, (request, service, path) => brokerAi(loadKeys()).forward(request, service, path));
    return (request) => {
      if (request?.type === "route" && typeof request.hash === "string") {
        const route = adminRoute(request.hash);
        if (route) sessionStorage.setItem(ROUTE_KEY, route);
        return;
      }
      void ai(request);
    };
  }

  /**
   * Shows a dialog in the broker's own part of the page, resolving with what the editor chose. One at a time: the
   * admin panel can make several calls at once, and each question opens only once the one before it is answered, so
   * none waits under another and each holds its own answers from when it's seen.
   */
  function dialog(...question: Parameters<typeof openDialog>): Promise<boolean> {
    const answer = lastDialog.then(() => openDialog(...question));
    lastDialog = answer.catch(() => false);
    return answer;
  }

  function openDialog(
    title: string,
    body: (Node | string)[],
    actions: { label: string; value: boolean; primary?: boolean }[],
  ): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const box = element("dialog", { class: "broker-dialog" }, element("h2", {}, title), ...body);
      const buttons = element("div", { class: "broker-actions" });
      const answers: HTMLButtonElement[] = [];
      for (const action of actions) {
        const button = element(
          "button",
          { type: "button", ...(action.primary && { class: "broker-primary" }) },
          action.label,
        );
        button.addEventListener("click", () => box.close(action.value ? "yes" : "no"));
        buttons.append(button);
        if (action.value) answers.push(button);
      }
      box.append(buttons);
      document.body.append(box);
      box.showModal();
      // Saying yes waits a moment, so a click the admin panel's frame timed for when the question opened does nothing.
      const stopHolding = holdAnswers(answers, window);
      box.addEventListener("close", () => {
        stopHolding();
        box.remove();
        resolve(box.returnValue === "yes");
      });
    });
  }

  /** What a plugin asks to do, a line each, as the broker says it. */
  function pluginLines(manifest: PluginManifest): string[] {
    const { permissions } = manifest;
    const list = (values: string[] | undefined, key: StringKey) =>
      values?.length ? [t(key, { list: values.join(", ") })] : [];
    const lines = [
      ...list(permissions.connect, "pluginConnect"),
      ...list(permissions.files, "pluginFiles"),
      ...list(permissions.secrets, "pluginSecrets"),
      ...list(permissions.read, "pluginRead"),
      ...list(permissions.write, "pluginWrite"),
      ...list(manifest.blocks, "pluginBlocks"),
      ...(manifest.admin ? [t("pluginAdmin")] : []),
      ...(manifest.build?.length ? [t("pluginBuild")] : []),
      ...(manifest.server ? [t("pluginServer")] : []),
      ...(manifest.editor ? [t("pluginEditor", { title: manifest.editor.title })] : []),
    ];
    return lines.length > 0 ? lines : [t("pluginNothing")];
  }

  function confirm(questions: BrokerQuestion[]): Promise<boolean> {
    const body: (Node | string)[] = [element("p", {}, t("confirmIntro"))];
    let publishes = false;
    for (const question of questions) {
      if (question.kind === "update") body.push(element("p", {}, t("confirmUpdate", { release: question.release })));
      else if (question.kind === "plugins") {
        publishes = true;
        for (const plugin of question.installed) {
          const { manifest } = plugin;
          body.push(
            element("p", {}, t("confirmPlugin", { title: manifest.title, name: plugin.name, release: plugin.release })),
            element("ul", {}, ...pluginLines(manifest).map((line) => element("li", {}, line))),
          );
          // Named here, where nothing the admin panel runs can change the words: it skips the wait.
          if (plugin.early) {
            body.push(
              element(
                "p",
                { class: "broker-warning" },
                t("confirmEarly", {
                  release: plugin.release,
                  from: plugin.early.from,
                  repository: plugin.early.repository,
                  workflow: plugin.early.workflow,
                }),
              ),
            );
          }
        }
        for (const name of question.removed) body.push(element("p", {}, t("confirmPluginRemove", { name })));
      } else if (question.kind === "theme-early") {
        publishes = true;
        body.push(
          element("p", {}, t("confirmThemeEarly", { name: question.name, release: question.release })),
          element(
            "p",
            { class: "broker-warning" },
            t("confirmEarly", {
              release: question.release,
              from: question.from,
              repository: question.repository,
              workflow: question.workflow,
            }),
          ),
        );
      } else if (question.kind === "editors") {
        body.push(
          element(
            "p",
            {},
            question.who
              ? t("confirmEditors", { who: question.who, role: question.role ? ` (${question.role})` : "" })
              : t("confirmEditorsPublish"),
          ),
        );
      } else if (question.kind === "editors-remove") {
        body.push(element("p", {}, t("confirmEditorsRemove", { who: question.who })));
      } else if (question.kind === "domain") {
        const key =
          question.change === "connect"
            ? "confirmDomainConnect"
            : question.change === "secure"
              ? question.primary
                ? "confirmDomainSecurePrimary"
                : "confirmDomainSecure"
              : "confirmDomainDisconnect";
        body.push(element("p", {}, t(key, { domain: question.domain })));
      } else if (question.kind === "comments-discussions") {
        body.push(element("p", {}, t("confirmCommentsDiscussions", { name: question.name })));
      } else if (question.kind === "task") {
        body.push(element("p", {}, t("confirmTask", { plugin: question.plugin, task: question.task })));
      } else if (question.kind === "updates-setup") {
        body.push(element("p", {}, t("confirmUpdatesSetup")));
      } else if (question.kind === "discard-draft") {
        body.push(element("p", {}, t("confirmDiscardDraft", { name: question.name })));
      } else if (question.kind === "comments-create") {
        body.push(element("p", {}, t("confirmCommentsCreate", { name: question.name })));
      } else if (question.kind === "comments-delete") {
        body.push(element("p", {}, t("confirmCommentsDelete")));
      } else {
        publishes = true;
        const intro =
          question.kind === "code"
            ? "confirmCode"
            : question.kind === "custom-code"
              ? "confirmCustomCode"
              : question.kind === "media-code"
                ? "confirmMediaCode"
                : "confirmSiteAddress";
        body.push(
          element("p", {}, t(intro)),
          element("ul", {}, ...question.paths.map((path) => element("li", {}, element("code", {}, path)))),
        );
      }
    }
    if (!publishes) body[0] = element("p", {}, t("confirmAskIntro"));
    return dialog(t(publishes ? "confirmTitle" : "confirmAskTitle"), body, [
      { label: t("cancel"), value: false },
      { label: t(publishes ? "confirmPublish" : "confirmAllow"), value: true, primary: true },
    ]);
  }

  /** Asks for an owner token in the broker's own dialog, and gives it to the backend, which keeps it in memory. */
  function askOwnerToken(signedIn: GitBackend): Promise<void> {
    const access = signedIn.ownerAccess;
    if (!access) throw new BrokerRefusedError("not-here", "This site's host has no owner token.");
    return askToken(access, t("ownerTitle"), t("ownerIntro"), t("ownerLabel"));
  }

  /** The same for a token for comments, where the site's sign-in can't reach their repository. */
  function askCommentsToken(signedIn: GitBackend): Promise<void> {
    const access = signedIn.comments?.access;
    if (!access) throw new BrokerRefusedError("not-here", "This site's host has no comments.");
    return askToken(access, t("commentsTitle"), t("commentsIntro"), t("commentsLabel"));
  }

  async function askToken(
    access: { tokenLink: { url: string }; applyToken(token: string): Promise<void> },
    title: string,
    intro: string,
    label: string,
  ): Promise<void> {
    const field = element("input", { type: "password", id: "broker-owner-token", autocomplete: "off" });
    const problem = element("p", { class: "broker-error", role: "alert" });
    for (;;) {
      const ok = await dialog(
        title,
        [
          element("p", {}, intro),
          element(
            "p",
            {},
            element("a", { href: access.tokenLink.url, target: "_blank", rel: "noreferrer" }, t("ownerCreate")),
          ),
          element("label", { for: "broker-owner-token" }, label),
          field,
          problem,
        ],
        [
          { label: t("cancel"), value: false },
          { label: t("ownerUse"), value: true, primary: true },
        ],
      );
      if (!ok) throw new BrokerRefusedError("declined", t("declined"));
      try {
        await access.applyToken(field.value.trim());
        return;
      } catch (error) {
        // Asked again, saying why, until it works or the editor gives up.
        problem.textContent = t("signInError", { message: message(error) });
      }
    }
  }

  /** The AI keys dialog: a key for each service, kept where the editor chose. */
  async function editKeys(onSaved: () => void) {
    const keys = loadKeys();
    const fields = new Map<ProviderId, HTMLInputElement>();
    const rows = AI_SERVICES.map((id) => {
      const field = element("input", { type: "password", id: `broker-ai-${id}`, autocomplete: "off" });
      const saved = keys[id as Exclude<ProviderId, "manual">];
      if (typeof saved === "string") field.value = saved;
      fields.set(id, field);
      return element("div", {}, element("label", { for: `broker-ai-${id}` }, PROVIDERS[id].name), field);
    });
    const remember = element("input", { type: "checkbox", id: "broker-ai-remember" });
    remember.checked = localStorage.getItem(AI_KEY) !== null;
    const saved = await dialog(
      t("aiTitle"),
      [
        element("p", {}, t("aiIntro")),
        ...rows,
        element("label", { class: "broker-check" }, remember, ` ${t("aiRemember")}`),
      ],
      [
        { label: t("cancel"), value: false },
        { label: t("aiSave"), value: true, primary: true },
      ],
    );
    if (!saved) return;
    const next: ServerKeys = {};
    for (const [id, field] of fields) {
      if (field.value.trim()) next[id as Exclude<ProviderId, "manual">] = field.value.trim();
    }
    saveKeys(next, remember.checked);
    // The admin panel learns which services it can ask when it connects again.
    onSaved();
  }
}
