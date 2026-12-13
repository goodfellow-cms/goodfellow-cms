import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AdminContext, type AdminContextValue } from "./admin-context.js";
import { aiReady, ServiceSettings } from "./ai-panel.js";
import { defaultStrings } from "./strings.js";

function render(settings: Omit<Parameters<typeof ServiceSettings>[0]["settings"], "remember">, broker: boolean) {
  const admin = { account: { broker } } as unknown as AdminContextValue;
  return renderToStaticMarkup(
    <AdminContext.Provider value={admin}>
      <ServiceSettings
        providers={["anthropic", "custom"]}
        settings={{ ...settings, remember: false }}
        onChange={() => {}}
      />
    </AdminContext.Provider>,
  );
}

describe("ServiceSettings", () => {
  it("asks for keys on the broker's page only where this session signed in there", () => {
    const signedInAtBroker = render({ provider: "anthropic", model: "" }, true);
    expect(signedInAtBroker).toContain("AI keys");
    expect(signedInAtBroker).not.toContain('type="password"');
    // A site with a broker, opened in a development server, signs in nowhere: keys are kept here.
    const development = render({ provider: "anthropic", model: "" }, false);
    expect(development).not.toContain("AI keys");
    expect(development).toContain('type="password"');
  });

  it("says a service of one's own can't be used through the broker", () => {
    const html = render({ provider: "custom", model: "" }, true);
    expect(html).toContain(defaultStrings["ai.customInBroker"].replaceAll("'", "&#x27;"));
    expect(html).not.toContain('type="password"');
    // Nor its address, which would send requests past the broker.
    expect(html).not.toContain('type="url"');
    expect(render({ provider: "custom", model: "" }, false)).toContain('type="url"');
  });

  it("can't ask a service of one's own from a broker's session, as the notice says", () => {
    const custom = { provider: "custom" as const, model: "m" };
    expect(aiReady(custom, true)).toBe(false);
    expect(aiReady(custom, false)).toBe(true);
    expect(aiReady({ provider: "anthropic", model: "m", server: "/api" }, true)).toBe(true);
    expect(aiReady({ provider: "manual", model: "" }, true)).toBe(true);
  });
});
