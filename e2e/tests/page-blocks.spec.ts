import { expect, readSiteFile, test, writeSiteFile } from "./helpers.js";

const block = (type: string, id: string, props: Record<string, unknown>) => ({
  type,
  props: { id, className: "", ...props },
});

const file = (data: unknown) => `${JSON.stringify({ version: 1, data }, null, 2)}\n`;

test("opens a Gallery's pictures larger, and keeps an Announcement bar a visitor closed hidden", async ({ page }) => {
  const picture = readSiteFile("public/media/placeholder.svg");
  writeSiteFile("public/media/church.svg", picture);
  writeSiteFile("public/media/hall.svg", picture);
  writeSiteFile(
    "content/pages/visit.json",
    file({
      root: { props: { title: "Visit" } },
      content: [
        block("Heading", "title", { text: "Visit us", level: "h1", align: "left", anchor: "" }),
        block("Gallery", "pictures", {
          images: [
            { src: "/media/church.svg", alt: "The church", caption: "Our church" },
            { src: "/media/hall.svg", alt: "The hall", caption: "" },
          ],
          columns: "2",
          crop: false,
          rounded: false,
          caption: "",
          lightbox: true,
          closeLabel: "Close",
          previousLabel: "Previous picture",
          nextLabel: "Next picture",
        }),
        block("Faq", "questions", {
          heading: "Questions",
          items: [{ question: "Where do I park?", answer: "<p>Behind the hall.</p>" }],
        }),
      ],
    }),
  );
  const header = JSON.parse(readSiteFile("content/layout/header.json"));
  header.data.content.unshift(
    block("AnnouncementBar", "news", {
      message: "Christmas Mass times are here",
      href: "/visit",
      linkLabel: "See them",
      colors: "primary",
      showFrom: "",
      hideAfter: "",
      closable: true,
      closeLabel: "Close",
    }),
  );
  writeSiteFile("content/layout/header.json", `${JSON.stringify(header, null, 2)}\n`);

  await page.goto("/visit");
  // The picture's link opens it larger, with its caption, and the arrow keys move to the next.
  await page.getByRole("link", { name: "The church" }).click();
  const dialog = page.locator("dialog[data-gf-lightbox-dialog]");
  await expect(page.getByRole("dialog", { name: "The church" })).toBeVisible();
  await expect(dialog.getByRole("img", { name: "The church" })).toBeVisible();
  await expect(dialog).toContainText("Our church");
  await page.keyboard.press("ArrowRight");
  await expect(dialog.getByRole("img", { name: "The hall" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("link", { name: "The church" })).toBeFocused();

  // Questions open to their answers.
  await page.getByText("Where do I park?").click();
  await expect(page.getByText("Behind the hall.")).toBeVisible();

  // Closed, the bar stays closed on the next page.
  const bar = page.getByRole("region", { name: "Christmas Mass times are here" });
  await expect(bar).toBeVisible();
  await bar.getByRole("button", { name: "Close" }).click();
  await expect(bar).toBeHidden();
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Christmas Mass times are here" })).toBeHidden();
  await expect(page.getByText("Christmas Mass times are here")).toBeHidden();
});

test("keeps the theme's muted text in a Search box and on the copy button inside a Section set to the main color", async ({
  page,
}) => {
  // Dark mode on, with its own muted text color, so both color schemes are checked.
  const settings = JSON.parse(readSiteFile("content/site.json"));
  settings.theme = {
    ...settings.theme,
    darkMode: true,
    darkColors: { background: "#0f172a", foreground: "#f8fafc", mutedForeground: "#94a3b8" },
  };
  writeSiteFile("content/site.json", `${JSON.stringify(settings, null, 2)}\n`);
  writeSiteFile(
    "content/pages/find.json",
    file({
      root: { props: { title: "Find" } },
      content: [
        block("Section", "band", {
          width: "normal",
          padding: "md",
          background: "primary",
          backgroundImage: "",
          content: [
            block("Search", "search", {
              placeholder: "Search",
              label: "Search this site",
              noResults: "No pages match “{query}”.",
              unavailable: "Search works on the published site.",
              found: "Pages found: {count}",
            }),
            block("Text", "quote", {
              content: "<blockquote><p>Come and see.</p></blockquote>",
              align: "left",
              className: "",
            }),
            block("Code", "snippet", {
              code: "npm create goodfellow",
              language: "shell",
              title: "",
              colors: "page",
              copyLabel: "Copy code",
              copiedLabel: "Copied",
              label: "Code",
              className: "",
            }),
          ],
        }),
      ],
    }),
  );
  await page.goto("/find");
  // The page's own Section, not the starter header's.
  const band = page.locator(".gf-section", { has: page.locator(".gf-search-input") });
  await expect(band).toHaveClass(/\bgf-on-primary\b/);
  const muted = (selector?: string) =>
    (selector ? band.locator(selector).first() : band).evaluate((element) =>
      getComputedStyle(element).getPropertyValue("--muted-foreground").trim().toLowerCase(),
    );
  const theme = () =>
    page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--muted-foreground").trim().toLowerCase(),
    );
  for (const [scheme, color] of [
    ["light", "#5e6e84"],
    ["dark", "#94a3b8"],
  ] as const) {
    await page.evaluate((value) => document.documentElement.setAttribute("data-gf-color-scheme", value), scheme);
    expect(await theme()).toBe(color);
    // On the main color, muted text is a mix of the Section's text color; on the box's own background, the theme's.
    expect(await muted()).not.toBe(await theme());
    expect(await muted(".gf-search-input")).toBe(await theme());
    expect(await muted(".gf-search-results")).toBe(await theme());
    // So does the Code block's copy button, whose background is see-through.
    expect(await muted(".gf-code-copy")).toBe(await theme());
    // A quote's muted text follows the Section's, not the theme's set once on the page.
    const quote = band.locator("blockquote");
    expect(await quote.evaluate((element) => getComputedStyle(element).color)).toBe(
      await band.evaluate((element) => {
        const probe = document.createElement("span");
        probe.style.color = "var(--muted-foreground)";
        element.append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      }),
    );
  }
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 800 } });

  test("opens a menu's submenus with their arrows, on the screen", async ({ page }) => {
    writeSiteFile(
      "content/menus.json",
      `${JSON.stringify(
        {
          version: 1,
          menus: {
            ...JSON.parse(readSiteFile("content/menus.json")).menus,
            visit: [
              { label: "Welcome", href: "/" },
              { label: "Times and directions", href: "/visit", children: [{ label: "Our people", href: "/about" }] },
            ],
          },
        },
        null,
        2,
      )}\n`,
    );
    writeSiteFile(
      "content/pages/visit.json",
      file({
        root: { props: { title: "Visit" } },
        content: [block("Menu", "links", { menu: "visit", orientation: "horizontal" })],
      }),
    );
    await page.goto("/visit");
    const menu = page.getByRole("navigation", { name: "visit" });
    const arrow = menu.getByRole("button", { name: "Times and directions" });
    const link = menu.getByRole("link", { name: "Our people" });
    await expect(link).toBeHidden();
    await arrow.tap();
    await expect(arrow).toHaveAttribute("aria-expanded", "true");
    await expect(link).toBeVisible();
    const box = await link.boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390);
    await arrow.tap();
    await expect(link).toBeHidden();
    await arrow.tap();
    await link.tap();
    await expect(page.getByRole("heading", { name: "About us", level: 1 })).toBeVisible();
  });

  test("swipes between a Gallery's larger pictures", async ({ page }) => {
    const picture = readSiteFile("public/media/placeholder.svg");
    writeSiteFile("public/media/church.svg", picture);
    writeSiteFile("public/media/hall.svg", picture);
    writeSiteFile(
      "content/pages/visit.json",
      file({
        root: { props: { title: "Visit" } },
        content: [
          block("Gallery", "pictures", {
            images: [
              { src: "/media/church.svg", alt: "The church", caption: "" },
              { src: "/media/hall.svg", alt: "The hall", caption: "" },
            ],
            columns: "2",
            lightbox: true,
          }),
        ],
      }),
    );
    await page.goto("/visit");
    await page.getByRole("link", { name: "The church" }).tap();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("img", { name: "The church" })).toBeVisible();

    // A finger's own events, which the browser takes over for scrolling unless the page says it's the page's.
    const touch = await page.context().newCDPSession(page);
    const swipe = async (from: number, to: number) => {
      const at = (x: number) => [{ x, y: 400 }];
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from) });
      for (let step = 1; step <= 10; step += 1) {
        const x = from + ((to - from) * step) / 10;
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(x) });
      }
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    await swipe(300, 90);
    await expect(dialog.getByRole("img", { name: "The hall" })).toBeVisible();
    await swipe(90, 300);
    await expect(dialog.getByRole("img", { name: "The church" })).toBeVisible();
  });
});
