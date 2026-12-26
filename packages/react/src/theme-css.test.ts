import { readFileSync } from "node:fs";
import { contrastRatio, DEFAULT_DARK_THEME_COLORS, DEFAULT_THEME_COLORS } from "@goodfellow-cms/core";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../theme.css", import.meta.url), "utf8");

/** The declarations of the rule whose selector list is exactly `selector`. */
function rule(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`No rule for ${selector}`);
  return css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
}

type Lab = [number, number, number];

function toLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function fromLinear(channel: number): number {
  const value = channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055;
  return Math.min(1, Math.max(0, value));
}

function oklab(hex: string): Lab {
  const [r, g, b] = [1, 3, 5].map((at) => toLinear(Number.parseInt(hex.slice(at, at + 2), 16) / 255)) as Lab;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function hex([lightness, a, b]: Lab): string {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return `#${rgb
    .map((channel) =>
      Math.round(fromLinear(channel) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** What `color-mix(in oklab, first <share>%, second)` gives. */
function mix(first: string, share: number, second: string): string {
  const [from, to] = [oklab(first), oklab(second)];
  return hex(from.map((value, index) => value * share + (to[index] as number) * (1 - share)) as Lab);
}

describe("theme.css", () => {
  it("gives form fields a border WCAG's 3:1 for controls allows, light and dark, where the theme gives none", () => {
    const share =
      /--color-field: var\(--input, var\(--gf-field, color-mix\(in oklab, var\(--foreground\) (\d+)%, var\(--background\)\)\)\)/.exec(
        css,
      )?.[1];
    expect(share).toBeDefined();
    for (const colors of [DEFAULT_THEME_COLORS, DEFAULT_DARK_THEME_COLORS]) {
      const input = mix(colors.foreground, Number(share) / 100, colors.background);
      expect(contrastRatio(input, colors.background)).toBeGreaterThanOrEqual(3);
    }
  });

  it("leaves shadcn/ui's input color on the border, which its dark outline buttons and tabs are filled with", () => {
    expect(css).toContain("--color-input: var(--input, var(--border));");
  });

  it("shows focus in the text's color too, where the ring's color is the background's", () => {
    const focus = rule(":where(a, button, summary, input, select, textarea, [tabindex]):focus-visible");
    expect(focus).toContain("outline: 2px solid var(--color-ring)");
    expect(focus).toMatch(/box-shadow:[^;]*var\(--color-background\)[^;]*var\(--color-foreground\)/);
  });

  it("keeps the notice's buttons in reach on a small screen, however long its message is", () => {
    const notice = rule("  .gf-consent");
    expect(notice).toContain("max-height: calc(100dvh - 2rem);");
    expect(notice).toContain("overflow-y: auto;");
  });

  it("leaves transitions and animations to what draws them, for visitors who ask for less motion", () => {
    const reduced = css.split(/@media \(prefers-reduced-motion:\s*reduce\)/)[1] ?? "";
    expect(reduced).toContain("scroll-behavior: auto");
    expect(reduced).not.toMatch(/(transition|animation)-duration|\*/);
  });

  it("gives the notice's other buttons the accent's text color on hover, and keeps Allow's", () => {
    expect(rule(".gf-consent button:hover")).toContain("color: var(--color-accent-foreground)");
    expect(rule(".gf-consent [data-gf-consent-accept]:hover,\n  .gf-consent-placeholder button:hover")).toContain(
      "color: var(--color-primary-foreground)",
    );
  });
});
