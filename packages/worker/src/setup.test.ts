import { describe, expect, it } from "vitest";
import {
  appManifest,
  appPermissions,
  appSecrets,
  convertManifest,
  createdAppSummary,
  deployedAddress,
  hasAppSecrets,
  manifestAction,
  needsNewSessionKey,
  newSessionKey,
  problemsToTell,
  readVar,
  setupCookie,
  setupCookieName,
  setupPage,
  setupRefusal,
  setupRequest,
  withVars,
} from "./setup.js";
import { LATER_PERMISSIONS, PERMISSIONS } from "./worker.js";

const WRANGLER = `// Goodfellow's sign-in worker.
{
  "name": "sign-in",
  "vars": {
    "EDIT_APP_SLUG": "goodfellow-cms",
    "OWNER_APP_SLUG": "goodfellow-cms-owner",
    "SETUP_ORIGINS": "https://goodfellowcms.com"
  }
  // Secrets, set with \`npx wrangler secret put NAME\`.
}
`;

/**
 * GitHub's names for the repository permissions apps may ask for, as its app manifests and installation tokens take
 * them. It refuses a manifest with any other ("Default permission records resource is not included in the list").
 */
const GITHUB_PERMISSIONS = new Set([
  "actions",
  "actions_variables",
  "administration",
  "checks",
  "contents",
  "deployments",
  "environments",
  "issues",
  "metadata",
  "packages",
  "pages",
  "pull_requests",
  "repository_hooks",
  "secret_scanning_alerts",
  "secrets",
  "security_events",
  "statuses",
  "vulnerability_alerts",
  "workflows",
]);

describe("appPermissions", () => {
  it("asks for permissions by GitHub's own names", () => {
    for (const kind of ["edit", "owner"] as const) {
      for (const name of Object.keys(appPermissions(kind))) expect(GITHUB_PERMISSIONS, name).toContain(name);
    }
    for (const later of Object.values(LATER_PERMISSIONS).flat()) expect(GITHUB_PERMISSIONS, later).toContain(later);
  });

  it("gives each app everything its tokens ask for", () => {
    expect(appPermissions("edit")).toEqual(PERMISSIONS.edit);
    const owner = appPermissions("owner");
    for (const purpose of [PERMISSIONS.owner, PERMISSIONS.setup]) {
      for (const [name, level] of Object.entries(purpose)) {
        expect(owner[name] === "write" || owner[name] === level, name).toBe(true);
      }
    }
    expect(owner).toEqual({
      administration: "write",
      pages: "write",
      actions: "write",
      contents: "write",
      workflows: "write",
      secrets: "write",
      actions_variables: "write",
      metadata: "read",
    });
  });
});

describe("appManifest", () => {
  it("describes an app that signs people in through the worker, and in while installing", () => {
    const manifest = appManifest({
      kind: "edit",
      name: "Goodfellow CMS",
      worker: "https://sign-in.someone.workers.dev/",
      redirect: "http://127.0.0.1:4000/created/edit",
      public: true,
    });
    expect(manifest).toMatchObject({
      name: "Goodfellow CMS",
      callback_urls: ["https://sign-in.someone.workers.dev/github/callback"],
      redirect_url: "http://127.0.0.1:4000/created/edit",
      hook_attributes: { url: "https://sign-in.someone.workers.dev", active: false },
      request_oauth_on_install: true,
      public: true,
      default_permissions: PERMISSIONS.edit,
      default_events: [],
    });
  });

  it("posts to the person's own settings or an organization's", () => {
    expect(manifestAction("abc")).toBe("https://github.com/settings/apps/new?state=abc");
    expect(manifestAction("abc", "St Example")).toBe(
      "https://github.com/organizations/St%20Example/settings/apps/new?state=abc",
    );
  });
});

describe("convertManifest", () => {
  const app = { id: 7, slug: "goodfellow-cms", client_id: "Iv1.a", client_secret: "secret", pem: "-----BEGIN RSA…" };

  it("asks GitHub for the created app's details and turns them into the worker's secrets", async () => {
    const requests: string[] = [];
    const created = await convertManifest("the-code", async (input, init) => {
      requests.push(`${init?.method} ${String(input)}`);
      return Response.json(app, { status: 201 });
    });
    expect(requests).toEqual(["POST https://api.github.com/app-manifests/the-code/conversions"]);
    expect(appSecrets("owner", created)).toEqual({
      OWNER_APP_ID: "7",
      OWNER_CLIENT_ID: "Iv1.a",
      OWNER_CLIENT_SECRET: "secret",
      OWNER_PRIVATE_KEY: "-----BEGIN RSA…",
    });
  });

  it("explains a code that doesn't work, without GitHub's answer", async () => {
    await expect(
      convertManifest("old", async () => Response.json({ message: "Not Found" }, { status: 404 })),
    ).rejects.toThrow("GitHub didn't give the app's details (404). Try creating the app again.");
    await expect(convertManifest("odd", async () => Response.json({ id: 7 }, { status: 201 }))).rejects.toThrow(
      "didn't include the app's keys",
    );
  });
});

describe("createdAppSummary", () => {
  const app = { id: 7, slug: "goodfellow-cms", client_id: "Iv1.a", client_secret: "secret", pem: "-----BEGIN RSA…" };

  it("names where the app is and whose it is, so someone else's isn't saved unnoticed", () => {
    expect(
      createdAppSummary({ ...app, html_url: "https://github.com/apps/goodfellow-cms", owner: { login: "parish" } }),
    ).toBe("https://github.com/apps/goodfellow-cms, owned by parish");
    expect(createdAppSummary(app)).toBe("goodfellow-cms, whose owner GitHub didn't say");
  });
});

describe("setupRequest", () => {
  const cookie = "a1b2c3";
  const options = { port: 4321, cookie };

  it("serves the page only under the name it's opened at", () => {
    expect(setupRequest({ host: "127.0.0.1:4321", path: "/" }, options)).toBe("serve");
    expect(setupRequest({ host: "localhost:4321", path: "/" }, options)).toBe("to-ip");
    // A website that points its own name at this computer sends that name.
    for (const host of ["attacker.example:4321", "127.0.0.1.attacker.example:4321", "127.0.0.1:80", "127.0.0.1", ""]) {
      expect(setupRequest({ host, path: "/" }, options)).toBe("wrong-host");
    }
    expect(setupRequest({ path: "/" }, options)).toBe("wrong-host");
  });

  it("shows the page, once it has given its cookie out, only to the browser that has it", () => {
    const [pair = ""] = setupCookie(cookie, 4321).split(";");
    const given = { ...options, given: true };
    expect(setupRequest({ host: "127.0.0.1:4321", path: "/" }, given)).toBe("taken");
    expect(setupRequest({ host: "127.0.0.1:4321", path: "/", cookie: `${setupCookieName(4321)}=wrong` }, given)).toBe(
      "taken",
    );
    expect(setupRequest({ host: "127.0.0.1:4321", path: "/", cookie: pair }, given)).toBe("serve");
    expect(setupRequest({ host: "127.0.0.1:4321", path: "/created/edit" }, given)).toBe("no-cookie");
    expect(setupRefusal({ host: "127.0.0.1:4321", path: "/" }, given)?.status).toBe(403);
    // A browser that keeps no cookie, as a private window can, is told so, not only that another window has the page.
    expect(setupRefusal({ host: "127.0.0.1:4321", path: "/" }, given)?.problem).toContain("private window");
  });

  it("gives its cookie out only at the address the setup opened, with its key", () => {
    const keyed = { ...options, key: "k3y" };
    expect(setupRequest({ host: "127.0.0.1:4321", path: "/" }, keyed)).toBe("no-key");
    expect(setupRequest({ host: "127.0.0.1:4321", path: "/", key: "other" }, keyed)).toBe("no-key");
    expect(setupRequest({ host: "127.0.0.1:4321", path: "/", key: "k3y" }, keyed)).toBe("serve");
    expect(setupRefusal({ host: "127.0.0.1:4321", path: "/" }, keyed)?.status).toBe(403);
    // Once given, the browser that has the cookie needs no key, and others are refused, key or not.
    const [pair = ""] = setupCookie(cookie, 4321).split(";");
    const given = { ...keyed, given: true };
    expect(setupRequest({ host: "127.0.0.1:4321", path: "/", cookie: pair }, given)).toBe("serve");
    expect(setupRequest({ host: "127.0.0.1:4321", path: "/", key: "k3y" }, given)).toBe("taken");
    // localhost is sent to 127.0.0.1 with the key it came with.
    expect(setupRefusal({ host: "localhost:4321", path: "/", key: "k3y" }, keyed)?.headers.location).toBe(
      "http://127.0.0.1:4321/?key=k3y",
    );
  });

  it("takes GitHub's way back only from the browser the page gave its cookie to", () => {
    const [pair = ""] = setupCookie(cookie, 4321).split(";");
    expect(setupCookie(cookie, 4321)).toContain("HttpOnly");
    expect(setupCookie(cookie, 4321)).toContain("SameSite=Lax");
    // A browser keeps one cookie a name for 127.0.0.1, whatever the port: the other setup page's, set after this
    // one's, must be another cookie, or GitHub's way back to this page is refused.
    const jar = new Map<string, string>();
    for (const header of [setupCookie(cookie, 4321), setupCookie("d4e5f6", 5432)]) {
      const [name = "", value = ""] = (header.split(";")[0] ?? "").split("=");
      jar.set(name, value);
    }
    const both = [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
    const otherPage = setupCookie("d4e5f6", 5432).split(";")[0] ?? "";
    for (const path of ["/created", "/created/edit", "/created/owner?code=x&state=y"]) {
      expect(setupRequest({ host: "127.0.0.1:4321", path, cookie: `other=1; ${pair}` }, options)).toBe("serve");
      expect(setupRequest({ host: "127.0.0.1:4321", path, cookie: both }, options)).toBe("serve");
      expect(setupRequest({ host: "127.0.0.1:4321", path, cookie: otherPage }, options)).toBe("no-cookie");
      expect(setupRequest({ host: "127.0.0.1:4321", path }, options)).toBe("no-cookie");
      expect(setupRequest({ host: "127.0.0.1:4321", path, cookie: `${setupCookieName(4321)}=wrong` }, options)).toBe(
        "no-cookie",
      );
      expect(
        setupRequest({ host: "127.0.0.1:4321", path, cookie: `x${setupCookieName(4321)}=${cookie}` }, options),
      ).toBe("no-cookie");
    }
  });
});

describe("problemsToTell", () => {
  it("gives each problem once, however often it's refused", () => {
    const toTell = problemsToTell();
    const taken = setupRefusal({ host: "127.0.0.1:4321", path: "/" }, { port: 4321, cookie: "a", given: true });
    if (!taken) throw new Error("Not refused");
    expect(toTell(taken)).toContain("opened already");
    expect(toTell(taken)).toBeUndefined();
    expect(toTell({ status: 403, headers: {}, body: "" })).toBeUndefined();
  });

  it("tells a browser without the cookie once for each app GitHub created", () => {
    const toTell = problemsToTell();
    const back = (path: string) => {
      const refused = setupRefusal({ host: "127.0.0.1:4321", path }, { port: 4321, cookie: "a" });
      if (!refused) throw new Error("Not refused");
      return refused;
    };
    expect(toTell(back("/created/edit"))).toContain("Delete the app GitHub just created");
    expect(toTell(back("/created/edit"))).toBeUndefined();
    expect(toTell(back("/created/owner"))).toContain("Delete the app GitHub just created");
    expect(toTell(back("/created/other"))).toContain("Delete the app GitHub just created");
    expect(toTell(back("/created/another"))).toBeUndefined();
  });
});

describe("setupRefusal", () => {
  const options = { port: 4321, cookie: "a1b2c3" };

  it("serves the page and GitHub's way back to the browser that opened it", () => {
    expect(setupRefusal({ host: "127.0.0.1:4321", path: "/" }, options)).toBeUndefined();
    const created = { host: "127.0.0.1:4321", path: "/created", cookie: `${setupCookieName(4321)}=a1b2c3` };
    expect(setupRefusal(created, options)).toBeUndefined();
  });

  it("says what to do, in the browser and the terminal, when GitHub comes back to another browser", () => {
    const refused = setupRefusal({ host: "127.0.0.1:4321", path: "/created/edit" }, options);
    expect(refused?.status).toBe(403);
    expect(refused?.problem).toContain("http://127.0.0.1:4321/");
    expect(refused?.problem).toContain("Delete the app GitHub just created");
    expect(refused?.body).toBe(`${refused?.problem}\n`);
  });

  it("sends localhost to 127.0.0.1, and tells the terminal nothing of other names", () => {
    expect(setupRefusal({ host: "localhost:4321", path: "/" }, options)).toMatchObject({
      status: 303,
      headers: { location: "http://127.0.0.1:4321/" },
    });
    const elsewhere = setupRefusal({ host: "attacker.example:4321", path: "/created" }, options);
    expect(elsewhere?.status).toBe(403);
    expect(elsewhere?.problem).toBeUndefined();
  });
});

describe("hasAppSecrets", () => {
  it("needs all four of an app's secrets", () => {
    const secrets = ["EDIT_APP_ID", "EDIT_CLIENT_ID", "EDIT_CLIENT_SECRET", "EDIT_PRIVATE_KEY", "OWNER_APP_ID"];
    expect(hasAppSecrets("edit", secrets)).toBe(true);
    expect(hasAppSecrets("owner", secrets)).toBe(false);
  });
});

describe("needsNewSessionKey", () => {
  it("makes a key where there's none, and a new one with new apps, so the old apps' sessions end", () => {
    expect(needsNewSessionKey([], false)).toBe(true);
    expect(needsNewSessionKey(["SESSION_KEY"], true)).toBe(true);
  });

  it("keeps the key the service has when its apps stay", () => {
    expect(needsNewSessionKey(["SESSION_KEY", "EDIT_APP_ID"], false)).toBe(false);
  });
});

describe("newSessionKey", () => {
  it("makes 32 random bytes", () => {
    const key = newSessionKey();
    expect(atob(key)).toHaveLength(32);
    expect(newSessionKey()).not.toBe(key);
  });
});

describe("wrangler.jsonc", () => {
  it("reads and changes settings, keeping comments and layout", () => {
    expect(readVar(WRANGLER, "SETUP_ORIGINS")).toBe("https://goodfellowcms.com");
    expect(readVar(WRANGLER, "MISSING")).toBeUndefined();
    const changed = withVars(WRANGLER, { EDIT_APP_SLUG: "parish-sign-in", SETUP_ORIGINS: "" });
    expect(changed).toBe(
      WRANGLER.replace('"goodfellow-cms"', '"parish-sign-in"').replace('"https://goodfellowcms.com"', '""'),
    );
    expect(withVars(changed, { SETUP_ORIGINS: 'a"b' })).toContain('"SETUP_ORIGINS": "a\\"b"');
    expect(readVar(withVars(changed, { SETUP_ORIGINS: 'a"b' }), "SETUP_ORIGINS")).toBe('a"b');
    expect(() => withVars(WRANGLER, { MISSING: "x" })).toThrow("wrangler.jsonc has no MISSING setting.");
  });
});

describe("deployedAddress", () => {
  it("finds the workers.dev address in Wrangler's output", () => {
    const output = [
      JSON.stringify({ type: "wrangler-session", version: 1 }),
      "not JSON",
      JSON.stringify({ type: "deploy", targets: ["sign-in.example.org/*", "https://sign-in.someone.workers.dev"] }),
      "",
    ].join("\n");
    expect(deployedAddress(output)).toBe("https://sign-in.someone.workers.dev");
    expect(deployedAddress(JSON.stringify({ type: "deploy", targets: ["https://sign-in.example.org"] }))).toBe(
      "https://sign-in.example.org",
    );
    expect(deployedAddress(JSON.stringify({ type: "deploy", targets: [] }))).toBeUndefined();
  });

  it("prefers the custom domain the owner chose, which Wrangler gives without https://", () => {
    const deploy = (...targets: string[]) => JSON.stringify({ type: "deploy", targets });
    expect(deployedAddress(deploy("sign-in.goodfellowcms.com (custom domain)"))).toBe(
      "https://sign-in.goodfellowcms.com",
    );
    expect(deployedAddress(deploy("https://sign-in.someone.workers.dev", "Sign-In.Example.org (custom domain)"))).toBe(
      "https://sign-in.example.org",
    );
    // A route is a pattern, not an address, and a name without a dot isn't a domain.
    expect(deployedAddress(deploy("example.org/sign-in/* (zone name: example.org)"))).toBeUndefined();
    expect(deployedAddress(deploy("localhost (custom domain)"))).toBeUndefined();
    // Nor is anything that isn't a host's name.
    for (const name of [".", "..example", "-x.example", "a..b", "x-.example", "sign_in.example.org"]) {
      expect(deployedAddress(deploy(`${name} (custom domain)`)), name).toBeUndefined();
    }
    expect(deployedAddress(deploy("https://sign-in.someone.workers.dev/"))).toBe("https://sign-in.someone.workers.dev");
    expect(deployedAddress("")).toBeUndefined();
  });
});

describe("setupPage", () => {
  it("posts the next app's manifest to GitHub, escaped", () => {
    const manifest = appManifest({
      kind: "owner",
      name: 'Owners "<b>"',
      worker: "https://sign-in.someone.workers.dev",
      redirect: "http://127.0.0.1:4000/created/owner",
      public: false,
    });
    const page = setupPage({
      created: { edit: { id: 1, slug: "parish-sign-in", client_id: "", client_secret: "s", pem: "k" } },
      next: { kind: "owner", action: manifestAction("a&b"), manifest },
    });
    expect(page).toContain("Created the editors' app, <strong>parish-sign-in</strong>.");
    expect(page).toContain('action="https://github.com/settings/apps/new?state=a%26b"');
    expect(page).not.toContain("<b>");
    const value = page.match(/name="manifest" value="([^"]*)"/)?.[1] ?? "";
    const decoded = value
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, "&");
    expect(JSON.parse(decoded)).toEqual(manifest);
  });

  it("says when both apps are created", () => {
    expect(setupPage({ created: {}, problem: "<oops>" })).toContain("&lt;oops&gt;");
    expect(setupPage({ created: {} })).toContain("Both apps are created.");
  });
});
