import { describe, expect, it } from "vitest";
import type { StringKey } from "./strings.js";
import { lastRunText } from "./updates-screen.js";

/** The string's key, with its values, so each test reads which string the screen shows. */
const t = (key: StringKey, values?: Record<string, string>) => (values ? `${key} ${JSON.stringify(values)}` : key);
const date = "October 10";

describe("what the Updates screen says of the last update", () => {
  it("says an up-to-date run moved Next.js where that's all it did", () => {
    const text = lastRunText(
      { state: "up-to-date", result: { state: "up-to-date", from: "0.4.2", nextjs: { from: "16.5.1", to: "16.5.2" } } },
      t,
      date,
    );
    expect(text).toEqual({ message: 'updates.last.nextjs {"date":"October 10","version":"16.5.2"}' });
  });

  it("says a run brought the site's files up to date as well as moving Next.js", () => {
    const text = lastRunText(
      {
        state: "up-to-date",
        result: {
          state: "up-to-date",
          from: "0.4.2",
          files: ["app/admin/[[...path]]/page.tsx"],
          nextjs: { from: "16.5.1", to: "16.5.2" },
        },
      },
      t,
      date,
    );
    expect(text).toEqual({
      message: 'updates.last.updatedSome {"date":"October 10"}',
      moved: 'updates.nextjs.moved {"from":"16.5.1","to":"16.5.2"}',
    });
  });

  it("says nothing was installed where Next.js only waits", () => {
    const text = lastRunText(
      {
        state: "up-to-date",
        result: { state: "up-to-date", from: "0.4.2", nextjs: { from: "16.5.1", to: "16.5.2", waits: "later" } },
      },
      t,
      date,
    );
    expect(text).toEqual({ message: 'updates.last.upToDate {"date":"October 10"}' });
  });

  it("says an updated run moved Next.js on a line of its own", () => {
    const text = lastRunText(
      {
        state: "updated",
        result: { state: "updated", from: "0.4.1", to: "0.4.2", nextjs: { from: "16.5.1", to: "16.5.2" } },
      },
      t,
      date,
    );
    expect(text).toEqual({
      message: 'updates.last.updated {"date":"October 10","version":"0.4.2"}',
      moved: 'updates.nextjs.moved {"from":"16.5.1","to":"16.5.2"}',
    });
  });

  it("keeps the installed Goodfellow version when a Next.js-only run fails", () => {
    const text = lastRunText({ state: "failed", result: { state: "failed", from: "0.4.2", step: "build" } }, t, date);
    expect(text).toEqual({
      message: 'updates.last.failed {"date":"October 10"} updates.failed.build {"version":"0.4.2"}',
    });
  });
});
