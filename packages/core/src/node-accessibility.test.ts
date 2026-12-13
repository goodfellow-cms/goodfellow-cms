import { describe, expect, it } from "vitest";
import {
  checkBuiltPages,
  checkBuiltPagesKept,
  checkedHash,
  parseChecksRecord,
  readChecksRecord,
} from "./node-accessibility.js";

const page = (path: string, file: string, main: string) => ({
  path,
  file,
  html: `<!doctype html><html lang="en"><head><title>Parish</title></head><body><div><header class="gf-header"><a href="/"><img src="/media/logo.svg" alt=""></a></header><main class="gf-main">${main}</main><footer class="gf-footer"><p>Parish</p></footer></div></body></html>`,
});

describe("checkBuiltPages", () => {
  it("lists what built pages have wrong, explained, and the header's problems once", async () => {
    const problems = await checkBuiltPages([
      page(
        "/",
        "content/pages/index.json",
        "<h1>Home</h1><table><tr><th></th><th>Sunday</th></tr><tr><td>Mass</td><td>10:00</td></tr></table>",
      ),
      page("/about", "content/pages/about.json", "<h1>About</h1><h3>History</h3>"),
    ]);
    expect(problems.map((problem) => [problem.kind, problem.file, "path" in problem && problem.path])).toEqual([
      ["no-alt", "content/layout/header.json", "/"],
      ["empty-link", "content/layout/header.json", "/"],
      ["accessibility", "content/pages/index.json", "/"],
      ["skipped-heading", "content/pages/about.json", "/about"],
    ]);
    // axe-core's rule, in plain words. Its own link-name and image-alt rules are left to the site checks.
    expect(problems[2]).toMatchObject({
      rule: "empty-table-header",
      help: "A table has a column or row heading with no text.",
      count: 1,
    });
  }, 30_000);

  it("never runs a page's own scripts or event handlers, which are the site's content, in the build", async () => {
    // Were either run, the picture without a description each adds would be found.
    const main =
      "<h1>Home</h1><script>document.body.append(Object.assign(document.createElement('img'), { src: '/a.png' }))</script>" +
      `<img src="/media/logo.svg" alt="" aria-hidden="true" onload="this.removeAttribute('alt'); this.removeAttribute('aria-hidden')" onerror="this.removeAttribute('alt'); this.removeAttribute('aria-hidden')">`;
    const problems = await checkBuiltPages([page("/", "content/pages/index.json", main)]);
    expect(problems.filter((problem) => problem.file === "content/pages/index.json")).toEqual([]);
  });

  it("checks a page as each size of screen shows it, where blocks are hidden on some", async () => {
    const nav = (className: string) => `<nav aria-label="main" class="${className}"><a href="/a">A</a></nav>`;
    const rules = async (main: string) =>
      (await checkBuiltPages([page("/", "content/pages/index.json", main)])).flatMap((problem) =>
        problem.kind === "accessibility" ? [problem.rule] : [],
      );
    // Two menus with the same name are a problem where both show,
    expect(await rules(`<h1>Home</h1>${nav("")}${nav("")}`)).toContain("landmark-unique");
    // but not when one shows on computers and the other below them.
    expect(await rules(`<h1>Home</h1>${nav("flex max-lg:hidden")}${nav("lg:hidden")}`)).toEqual([]);
    expect(await rules(`<h1>Home</h1>${nav("hidden lg:flex")}${nav("lg:hidden")}`)).toEqual([]);
    // What only phones show is still checked.
    expect(await rules(`<h1>Home</h1><input class="sm:hidden" type="text">`)).toContain("label");
  }, 60_000);
});

describe("checkBuiltPagesKept", () => {
  const broken = page("/", "content/pages/index.json", "<h1>Home</h1><table><tr><th></th></tr></table>");
  const fine = page("/about", "content/pages/about.json", "<h1>About</h1>");

  it("keeps what the last build found on pages whose HTML is the same, and checks the rest", async () => {
    const first = await checkBuiltPagesKept([broken, fine]);
    expect(first).toMatchObject({ checked: 2, kept: 0 });
    const before = first.problems.filter((problem) => problem.kind === "accessibility");
    expect(before).toHaveLength(1);

    // Only its scripts and links changed, as every page's do when a build's files get new names.
    const restyled = {
      ...broken,
      html: broken.html.replace(
        "<head>",
        '<head><link rel="stylesheet" href="/assets/index-b4d.css"><script>1</script>',
      ),
    };
    const changed = page("/about", "content/pages/about.json", "<h1>About</h1><h3>History</h3>");
    const second = await checkBuiltPagesKept([restyled, changed], parseChecksRecord(JSON.stringify(first.record)));
    expect(second).toMatchObject({ checked: 1, kept: 1 });
    // What's kept is the same as checking again would find, at the page's own address and file.
    expect(second.problems.filter((problem) => problem.kind === "accessibility")).toEqual(before);
    // The site checks that need rendered pages are always made again.
    expect(second.problems.map((problem) => problem.kind)).toContain("skipped-heading");
  }, 30_000);

  it("counts as kept only what the last build found, not pages of this build's with the same HTML", async () => {
    const copy = { ...broken, path: "/copy" };
    expect(await checkBuiltPagesKept([broken, copy])).toMatchObject({ checked: 2, kept: 0 });
  }, 30_000);

  it("counts pages that share kept findings as kept, and never gives a members' page the last build's", async () => {
    const first = await checkBuiltPagesKept([broken]);
    const copy = { ...broken, path: "/copy" };
    expect(await checkBuiltPagesKept([broken, copy], first.record)).toMatchObject({ checked: 0, kept: 2 });
    // A public page with the same HTML takes the last build's; the members' page after it is checked.
    const members = { ...broken, path: "/members", membersOnly: true };
    expect(await checkBuiltPagesKept([broken, members], first.record)).toMatchObject({ checked: 1, kept: 1 });
  }, 30_000);

  it("checks members' pages every build, and leaves them out of the record anyone can read", async () => {
    const members = { ...page("/members", "content/pages/members.json", "<h1>Members</h1><h4>Hidden</h4>") };
    const first = await checkBuiltPagesKept([fine, { ...members, membersOnly: true }]);
    expect(Object.keys(first.record.pages)).toEqual([checkedHash(fine.html)]);
    // Even where a record holds its hash, as one made before it was for members would.
    const earlier = (await checkBuiltPagesKept([fine, members])).record;
    expect(await checkBuiltPagesKept([{ ...members, membersOnly: true }], earlier)).toMatchObject({
      checked: 1,
      kept: 0,
    });
  }, 30_000);

  it("checks everything again where the record was made by other checks", async () => {
    const first = await checkBuiltPagesKept([broken]);
    const other = { ...first.record, checker: "an older release" };
    expect(await checkBuiltPagesKept([broken], other)).toMatchObject({ checked: 1, kept: 0 });
  }, 30_000);

  it("keeps no address or file of the site's in the record it publishes", async () => {
    const { record } = await checkBuiltPagesKept([broken]);
    const text = JSON.stringify(record);
    expect(text).not.toContain("content/pages");
    expect(text).not.toContain('"/"');
    expect(Object.values(record.pages)).toEqual([
      [expect.objectContaining({ rule: "empty-table-header", in: "page" })],
    ]);
  }, 30_000);
});

describe("checkedHash", () => {
  it("leaves out scripts and links, in any case, and nothing else", () => {
    const html = "<html><head><title>A</title></head><body><p>Hi</p></body></html>";
    const same =
      '<html><head><LINK rel="preload" href="/a-1.js"><title>A</title></head><body><p>Hi</p><Script src="/x.js"></script><script>self.__next_f.push([1,"x"])</SCRIPT ></body></html>';
    expect(checkedHash(same)).toBe(checkedHash(html));
    expect(checkedHash(html.replace("Hi", "Bye"))).not.toBe(checkedHash(html));
    // Elements whose names only start the same way are kept.
    expect(checkedHash(html.replace("<p>Hi</p>", "<linkish>Hi</linkish>"))).not.toBe(
      checkedHash(html.replace("<p>Hi</p>", "")),
    );
  });

  it("never takes out text that only looks like a script, so a change after it changes the hash", () => {
    const end = '<p>One</p><script src="/x.js"></script><p>Two</p>';
    for (const before of [
      "<!-- <script -->",
      "<!--><script-->",
      '<p title="<script">x</p>',
      "<p title='a > <script'>x</p>",
      "<textarea><script></textarea>",
      "<style>a::after { content: '<script'; }</style>",
      "<svg><![CDATA[<script]]></svg>",
      "<!doctype html><?php <script ?>",
    ]) {
      const html = `${before}${end}`;
      expect(checkedHash(html.replace("One", "1")), before).not.toBe(checkedHash(html));
      expect(checkedHash(html.replace("Two", "2")), before).not.toBe(checkedHash(html));
    }
    // Letters whose lower case is longer (İ) don't move where the script ends.
    const dotted = "<p>İ</p><button><script>0</script>A</button>";
    expect(checkedHash(dotted.replace(">A<", "> <"))).not.toBe(checkedHash(dotted));
    expect(checkedHash(dotted)).toBe(checkedHash("<p>İ</p><button>A</button>"));
    // A real script after them is still left out.
    expect(checkedHash(`<!-- <script --><p>A</p><script>1</script>`)).toBe(checkedHash(`<!-- <script --><p>A</p>`));
  });

  it("takes as long as the page is long, whatever it holds", () => {
    const long = `<script${" ".repeat(200_000)}`.repeat(5) + "<".repeat(200_000);
    const started = performance.now();
    checkedHash(long);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe("parseChecksRecord", () => {
  it("takes only a record as builds write it", () => {
    const hash = "a".repeat(64);
    const good = { version: 1, checker: "x", pages: { [hash]: [{ rule: "r", help: "h", count: 1, in: "page" }] } };
    expect(parseChecksRecord(JSON.stringify(good))).toEqual(good);
    for (const bad of [
      "not json",
      "[]",
      JSON.stringify({ ...good, version: 2 }),
      JSON.stringify({ ...good, pages: { "not-a-hash": [] } }),
      JSON.stringify({ ...good, pages: { [hash]: [{ rule: "r", help: "h", count: 0, in: "page" }] } }),
      JSON.stringify({ ...good, pages: { [hash]: [{ rule: "r", help: "h", count: 1, in: "sidebar" }] } }),
    ]) {
      expect(parseChecksRecord(bad)).toBeUndefined();
    }
  });
});

describe("readChecksRecord", () => {
  const hash = "b".repeat(64);
  const text = JSON.stringify({ version: 1, checker: "x", pages: { [hash]: [] } });

  it("reads the last build's record at the Site address, under its path", async () => {
    const asked: string[] = [];
    const fetch = async (address: string) => {
      asked.push(address);
      return new Response(text, { headers: { "content-type": "application/json" } });
    };
    expect(await readChecksRecord("https://example.org/parish/", { env: {}, fetch })).toMatchObject({ checker: "x" });
    expect(asked).toEqual(["https://example.org/parish/goodfellow-checks.json"]);
  });

  it("reads nothing without a Site address, where GOODFELLOW_CHECK_ALL says so, or where it can't", async () => {
    let asked = 0;
    const fetch = async () => {
      asked += 1;
      return new Response("missing", { status: 404 });
    };
    expect(await readChecksRecord(undefined, { env: {}, fetch })).toBeUndefined();
    expect(
      await readChecksRecord("https://example.org", { env: { GOODFELLOW_CHECK_ALL: "1" }, fetch }),
    ).toBeUndefined();
    expect(asked).toBe(0);
    expect(await readChecksRecord("https://example.org", { env: {}, fetch })).toBeUndefined();
    expect(asked).toBe(1);
  });
});
