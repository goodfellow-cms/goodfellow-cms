import type { SiteSettings } from "@goodfellow-cms/core";
import { SiteProvider } from "@goodfellow-cms/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Paywall, type PaywallProps } from "./paywall.tsx";

/** The paywall's HTML on a page at `/news/members`, with `props` over its defaults. */
function paywallHtml(props: Partial<PaywallProps>): string {
  const render = Paywall.render as (props: Partial<PaywallProps>) => React.ReactElement;
  const Block = () => render(props);
  return renderToStaticMarkup(
    <SiteProvider
      value={{ settings: { title: "Example" } as SiteSettings, menus: {}, path: "/news/members", collections: [] }}
    >
      <Block />
    </SiteProvider>,
  );
}

describe("the Paywall block", () => {
  it("puts its Style on its outermost element", () => {
    const html = paywallHtml({ className: "my-16 bg-accent" });
    const outermost = html.slice(0, html.indexOf(">") + 1);
    expect(outermost).toContain("my-16");
    expect(outermost).toContain("bg-accent");
    // The editor's choices win over the block's own.
    expect(outermost).not.toContain("my-8");
    expect(outermost).not.toContain("bg-muted");
  });
});
