import { type BuiltPage, checkBuiltPagesKept, checkThreads } from "@goodfellow-cms/core/accessibility";
import { describe, expect, it } from "vitest";

// Pages axe-core finds problems on: a button and a list box with no names, each on its own page, as the site's
// content would leave them.
function page(index: number): BuiltPage {
  const body =
    index % 2 === 0
      ? `<button class="b${index}"></button>`
      : `<label>Choice</label><select class="s${index}"><option>One</option></select>`;
  return {
    path: `/page-${index}`,
    file: `content/pages/page-${index}.json`,
    html: `<!doctype html><html lang="en"><head><title>Page ${index}</title></head><body><main data-gf-content><h1>Page ${index}</h1>${body}</main></body></html>`,
  };
}

// These run core's build, since its threads start from the worker script beside it there.
describe("accessibility checks on threads", () => {
  it("find the same on worker threads as in this one", async () => {
    const pages = Array.from({ length: 6 }, (_, index) => page(index));
    const here = await checkBuiltPagesKept(pages, undefined, { threads: 0 });
    const threaded = await checkBuiltPagesKept(pages, undefined, { threads: 3 });
    expect(here.threads).toBe(0);
    expect(threaded.threads).toBe(3);
    expect(here.problems.length).toBeGreaterThan(0);
    expect(threaded.problems).toEqual(here.problems);
    expect(threaded.record).toEqual(here.record);
    expect(threaded.checked).toBe(6);
  }, 120_000);

  it("start threads only for enough pages, one per processor at most", () => {
    expect(checkThreads(3, 8)).toBe(0);
    expect(checkThreads(8, 8)).toBe(2);
    expect(checkThreads(54, 4)).toBe(4);
    expect(checkThreads(500, 64)).toBe(8);
    expect(checkThreads(500, 1)).toBe(0);
  });
});
