import type { Config } from "@puckeditor/core";
import { describe, expect, it } from "vitest";
import { withOwnersOnlyLocked } from "./owners-only.js";

const config: Config = {
  root: {
    fields: {
      title: { type: "text", label: "Title" },
      visibility: {
        type: "radio",
        label: "Who can see this page",
        metadata: { owners: true },
        options: [
          { label: "Everyone", value: "everyone" },
          { label: "Only signed-in members", value: "members" },
        ],
      },
    },
  },
  components: {
    Html: {
      fields: { html: { type: "textarea" }, sanitize: { type: "radio", options: [], metadata: { owners: true } } },
      render: () => <div />,
    },
    Text: { fields: { text: { type: "text" } }, render: () => <p /> },
  },
};

describe("owners-only settings in the editor", () => {
  it("are shown but not changeable, the page's own included", () => {
    const locked = withOwnersOnlyLocked(config);
    expect(locked.root?.fields?.visibility?.type).toBe("custom");
    expect(locked.root?.fields?.visibility?.label).toBe("Who can see this page");
    expect(locked.root?.fields?.title).toBe(config.root?.fields?.title);
    expect(locked.components.Html?.fields?.sanitize?.type).toBe("custom");
    expect(locked.components.Html?.fields?.html).toBe(config.components.Html?.fields?.html);
    expect(locked.components.Text).toBe(config.components.Text);
  });
});

describe("owners-only settings in lists, groups, and resolved settings", () => {
  it("are locked wherever a block has them", async () => {
    const owners = { type: "radio", options: [], metadata: { owners: true } } as const;
    const nested: Config = {
      components: {
        Cards: {
          fields: {
            cards: { type: "array", arrayFields: { html: { type: "textarea" }, sanitize: owners } },
            more: { type: "object", objectFields: { sanitize: owners } },
          },
          resolveFields: async () => ({ title: { type: "text" }, sanitize: owners }),
          render: () => <div />,
        },
      },
    };
    const locked = withOwnersOnlyLocked(nested).components.Cards as unknown as {
      fields: Record<
        string,
        { arrayFields?: Record<string, { type: string }>; objectFields?: Record<string, { type: string }> }
      >;
      resolveFields: () => Promise<Record<string, { type: string }>>;
    };
    expect(locked.fields.cards?.arrayFields?.sanitize?.type).toBe("custom");
    expect(locked.fields.cards?.arrayFields?.html?.type).toBe("textarea");
    expect(locked.fields.more?.objectFields?.sanitize?.type).toBe("custom");
    const resolved = await locked.resolveFields();
    expect(resolved.sanitize?.type).toBe("custom");
    expect(resolved.title?.type).toBe("text");
  });

  it("stay locked as they were where resolveFields gives back the fields Puck gave it", async () => {
    const visibility = config.root?.fields?.visibility;
    const page: Config = {
      root: {
        fields: { visibility: visibility as NonNullable<typeof visibility> },
        resolveFields: (_data: unknown, { fields }: { fields: unknown }) => fields,
      } as Config["root"],
      components: {},
    };
    const root = withOwnersOnlyLocked(page).root as unknown as {
      fields: Record<string, unknown>;
      resolveFields: (data: unknown, params: { fields: unknown }) => Promise<Record<string, unknown>>;
    };
    // Puck gives resolveFields the fields it already has, which are locked.
    const resolved = await root.resolveFields({}, { fields: root.fields });
    expect(resolved.visibility).toBe(root.fields.visibility);
    expect((resolved.visibility as { lockedField?: unknown }).lockedField).toBe(visibility);
  });
});
