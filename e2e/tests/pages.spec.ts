import {
  canvas,
  editor,
  expect,
  expectSandboxed,
  field,
  openPageEditor,
  publishInEditor,
  readJson,
  readSiteFile,
  shown,
  statusMessages,
  test,
  writeSiteFile,
} from "./helpers.js";

test("lists the site's pages", async ({ page }) => {
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Pages" })).toBeVisible();
  for (const title of ["Welcome", "About us", "Page not found"]) {
    await expect(page.getByRole("link", { name: title, exact: true })).toBeVisible();
  }
  // The table's own border closes it, so its last row draws no line of its own over it.
  const rows = page.locator(".gfa-table tbody tr");
  await expect(rows.first().locator("td").first()).toHaveCSS("border-bottom-width", "1px");
  await expect(rows.last().locator("td").first()).toHaveCSS("border-bottom-width", "0px");
});

test("shows the header's links under a menu button on phones, and across the header on wider screens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  const button = page.locator("header summary.gf-menu-button");
  const panel = page.locator("header .gf-menu-panel");
  await expect(panel).toBeHidden();
  await button.click();
  await expect(panel.getByRole("link", { name: "About" })).toBeVisible();
  await panel.getByRole("link", { name: "About" }).click();
  await expect(page.getByRole("heading", { name: "About us", level: 1 })).toBeVisible();

  await page.setViewportSize({ width: 1200, height: 800 });
  await expect(page.locator("header summary.gf-menu-button")).toBeHidden();
  await expect(page.locator("header ul.gf-menu-list").last().getByRole("link", { name: "News" })).toBeVisible();
});

test("edits and publishes a page", async ({ page, request }) => {
  await openPageEditor(page, "/about", "About us");
  await canvas(page).getByRole("heading", { name: "About us" }).click();
  await field(page, "text").fill("About our parish");
  await expect(canvas(page).getByRole("heading", { name: "About our parish" })).toBeVisible();

  await publishInEditor(page);
  await expect(shown(page, "Published.", { exact: true })).toBeVisible();

  const file = readSiteFile("content/pages/about.json");
  expect(file).toContain('"text": "About our parish"');
  expect(file).not.toContain('"zones"');
  // The live page shows the change, and the editor kept its state instead of reloading.
  expect(await (await request.get("/about")).text()).toContain("About our parish");
  await expect(canvas(page).getByRole("heading", { name: "About our parish" })).toBeVisible();
});

test("styles Tailwind classes typed in the editor before the site is rebuilt", async ({ page }) => {
  await openPageEditor(page, "/about", "About us");
  const heading = canvas(page).getByRole("heading", { name: "About us" });
  await heading.click();
  // An arbitrary value no content file uses, so only the in-browser Tailwind can have generated it.
  await editor(page).locator(".gfa-style-field:visible").getByLabel("Other CSS classes").fill("text-[rgb(200,30,30)]");
  await expect(heading).toHaveCSS("color", "rgb(200, 30, 30)");
});

test("shows the site's header and footer around the page being edited", async ({ page }) => {
  await openPageEditor(page, "/about", "About us");
  await expect(canvas(page).locator("header.gf-header")).toContainText("My site");
  await expect(canvas(page).locator("footer.gf-footer")).toContainText("Built with Goodfellow");
});

test("creates a page", async ({ page }) => {
  await page.goto("/admin");
  await page.getByRole("button", { name: "New page" }).click();
  await page.getByLabel("Page title").fill("Mass & Confession Times");
  await expect(page.getByLabel("Address")).toHaveValue("/mass-confession-times");
  await page.getByRole("button", { name: "Create page" }).click();

  await expect(page).toHaveURL(/#\/pages\/edit\?path=%2Fmass-confession-times$/);
  // It isn't on the site until someone publishes it.
  expect(readJson("content/pages/mass-confession-times.json")).toEqual({
    version: 1,
    notPublished: true,
    data: { root: { props: { title: "Mass & Confession Times" } }, content: [] },
  });
  await expect(page.getByText("Not on the site yet: Publish puts it there.")).toBeVisible();
  expect((await page.request.get("/mass-confession-times")).status()).toBe(404);

  await page.goto("/admin");
  const row = page.getByRole("row", { name: /Mass & Confession Times/ });
  await expect(row).toContainText("Not published yet");
  await expect(row.getByRole("link", { name: "View" })).toHaveCount(0);
  await row.getByRole("button", { name: "Publish" }).click();
  await expect(row.getByRole("link", { name: "View" })).toBeVisible();
  expect(readJson("content/pages/mass-confession-times.json")).toEqual({
    version: 1,
    data: { root: { props: { title: "Mass & Confession Times" } }, content: [] },
  });
  await expect.poll(async () => (await page.request.get("/mass-confession-times")).status()).toBe(200);
});

test("duplicates a page, so a similar one doesn't start from scratch", async ({ page }) => {
  const about = readJson("content/pages/about.json") as { data: { root: { props: object } } };
  await page.goto("/admin");
  const aboutRow = page.getByRole("row", { name: /About us/ });
  await aboutRow.getByRole("button", { name: "More actions" }).click();
  await aboutRow.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(page.getByRole("dialog", { name: 'Duplicate "About us"' })).toBeVisible();
  await expect(page.getByLabel("Page title")).toHaveValue("About us (copy)");
  await expect(page.getByLabel("Address")).toHaveValue("/about-us-copy");
  await page.getByLabel("Page title").fill("Our history");
  await expect(page.getByLabel("Address")).toHaveValue("/our-history");
  await page.getByRole("button", { name: "Duplicate page" }).click();

  await expect(page).toHaveURL(/#\/pages\/edit\?path=%2Four-history$/);
  await expect(canvas(page).getByRole("heading", { name: "About us" })).toBeVisible({ timeout: 20_000 });
  // The same blocks and settings, with the new title.
  expect(readJson("content/pages/our-history.json")).toEqual({
    ...about,
    notPublished: true,
    data: { ...about.data, root: { ...about.data.root, props: { ...about.data.root.props, title: "Our history" } } },
  });
});

test("refuses addresses that can't be used", async ({ page }) => {
  await page.goto("/admin");
  await page.getByRole("button", { name: "New page" }).click();
  await page.getByLabel("Page title").fill("Another about page");
  const address = page.getByLabel("Address");

  await address.fill("/about");
  await page.getByRole("button", { name: "Create page" }).click();
  await expect(page.getByText("Another page already uses this address.")).toBeVisible();

  await address.fill("/admin");
  await expect(page.getByText(/This address can't be used: the admin panel uses it/)).toBeVisible();

  // It would be stored in the file of the page above it, the home page here.
  await address.fill("/index");
  await expect(page.getByText(/This address can't be used: the admin panel uses it/)).toBeVisible();

  await address.fill("/Not Valid");
  await expect(page.getByText(/Use lowercase letters, numbers, and hyphens/)).toBeVisible();
});

test("changes a page's address, updates links to it, and sends visitors on from the old one", async ({ page }) => {
  await page.goto("/admin");
  const aboutRow = page.getByRole("row", { name: /About us/ });
  await aboutRow.getByRole("button", { name: "More actions" }).click();
  await aboutRow.getByRole("menuitem", { name: "Change address" }).click();
  await page.getByLabel("New address").fill("/about-us");
  await page.getByRole("button", { name: "Change address" }).last().click();

  await expect(page.getByRole("row", { name: /About us/ })).toContainText("/about-us");
  expect(() => readSiteFile("content/pages/about.json")).toThrow();
  expect(readJson("content/pages/about-us.json")).toMatchObject({ data: { root: { props: { title: "About us" } } } });
  expect(readSiteFile("content/menus.json")).toContain('"href": "/about-us"');
  expect(readSiteFile("content/menus.json")).not.toContain('"href": "/about"');
  // The home page's button to it, too.
  expect(readSiteFile("content/pages/index.json")).toContain('"href": "/about-us"');
  expect(readSiteFile("content/pages/index.json")).not.toContain('"href": "/about"');
  expect(readJson("content/redirects.json")).toEqual({ version: 1, redirects: [{ from: "/about", to: "/about-us" }] });

  await page.goto("/about");
  await expect(page).toHaveURL(/\/about-us\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("deletes a page", async ({ page }) => {
  await page.goto("/admin");
  const homeRow = page.getByRole("row", { name: /Welcome/ });
  await homeRow.getByRole("button", { name: "More actions" }).click();
  await expect(homeRow.getByRole("menuitem", { name: "Delete" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(homeRow.getByRole("menu")).toBeHidden();
  await expect(homeRow.getByRole("button", { name: "More actions" })).toBeFocused();
  const notFoundRow = page.getByRole("row", { name: /Page not found/ });
  await notFoundRow.getByRole("button", { name: "More actions" }).click();
  await notFoundRow.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete page" }).click();

  await expect(page.getByRole("link", { name: "Page not found" })).toHaveCount(0);
  expect(() => readSiteFile("content/pages/404.json")).toThrow();
});

test("opens a page's other actions from the keyboard", async ({ page }) => {
  await page.goto("/admin");
  const row = page.getByRole("row", { name: /About us/ });
  await row.getByRole("button", { name: "More actions" }).focus();
  await page.keyboard.press("Enter");
  await expect(row.getByRole("menuitem", { name: "Change address" })).toBeFocused();

  // Up from the first action goes to the last, as menus do.
  await page.keyboard.press("ArrowUp");
  await expect(row.getByRole("menuitem", { name: "Delete" })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(row.getByRole("menuitem", { name: "Change address" })).toBeFocused();

  // Tabbing past the last action closes the menu, so it never stays open behind what has focus.
  await page.keyboard.press("End");
  await page.keyboard.press("Tab");
  await expect(row.getByRole("menu")).toBeHidden();

  // The dialog an action opens gives focus back to the button once it closes, not to the top of the page.
  const button = row.getByRole("button", { name: "More actions" });
  await button.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(button).toBeFocused();

  // So does one of the dialog's own buttons.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(button).toBeFocused();
});

test("doesn't overwrite changes someone else made in the meantime", async ({ page }) => {
  await openPageEditor(page, "/about", "About us");
  const original = readSiteFile("content/pages/about.json");
  const theirs = original.replace('"text": "About us"', '"text": "Their heading"');
  writeSiteFile("content/pages/about.json", theirs);

  await canvas(page).getByRole("heading", { name: "About us" }).click();
  await field(page, "text").fill("My heading");
  await publishInEditor(page);

  await expect(page.getByRole("alert")).toContainText("Someone else changed the site");
  expect(readSiteFile("content/pages/about.json")).toBe(theirs);

  // Reloading shows their version, so publishing again can't put the old one back over it.
  await page.getByRole("alert").getByRole("button", { name: "Reload" }).click();
  await expect(statusMessages(page)).toContainText("This is the page as the other person left it");
  await expect(canvas(page).getByRole("heading", { name: "Their heading" })).toBeVisible();
  await canvas(page).getByRole("heading", { name: "Their heading" }).click();
  await field(page, "text").fill("Our heading");
  await publishInEditor(page);
  await expect(shown(page, "Published.", { exact: true })).toBeVisible();
  expect(readSiteFile("content/pages/about.json")).toContain('"text": "Our heading"');
});

test("puts the editor's own changes back after reloading someone else's", async ({ page }) => {
  await openPageEditor(page, "/about", "About us");
  const original = readSiteFile("content/pages/about.json");
  writeSiteFile("content/pages/about.json", original.replace('"text": "About us"', '"text": "Their heading"'));

  await canvas(page).getByRole("heading", { name: "About us" }).click();
  await field(page, "text").fill("My heading");
  await publishInEditor(page);
  await page.getByRole("alert").getByRole("button", { name: "Reload" }).click();
  await expect(canvas(page).getByRole("heading", { name: "Their heading" })).toBeVisible();

  await page.getByRole("button", { name: "Put my changes back" }).click();
  await expect(canvas(page).getByRole("heading", { name: "My heading" })).toBeVisible();
  await publishInEditor(page);
  await expect(shown(page, "Published.", { exact: true })).toBeVisible();
  expect(readSiteFile("content/pages/about.json")).toContain('"text": "My heading"');
});

test("asks before leaving a page with unpublished changes", async ({ page }) => {
  await openPageEditor(page, "/about", "About us");
  await canvas(page).getByRole("heading", { name: "About us" }).click();
  await field(page, "text").fill("Unsaved heading");

  await page.getByRole("link", { name: "Site settings" }).click();
  const leave = page.getByRole("dialog", { name: "Leave without publishing?" });
  await leave.getByRole("button", { name: "Stay on this page" }).click();
  await expect(leave).toBeHidden();
  await expect(page).toHaveURL(/#\/pages\/edit/);

  await page.getByRole("link", { name: "Site settings" }).click();
  await leave.getByRole("button", { name: "Leave and lose changes" }).click();
  await expect(page).toHaveURL(/#\/settings\/general$/);
});

test("hides a block on phones with its Style settings, as the editor's preview widths show", async ({ page }) => {
  await openPageEditor(page, "/", "Welcome to my site");
  await canvas(page).locator('[data-puck-component="Heading-features"]').click();
  const style = editor(page).locator(".gfa-style-field:visible");
  const hideOn = style.getByRole("group", { name: "Hide on" });
  await hideOn.getByLabel("Phones (narrower than 640px)").check();
  await expect(hideOn).toContainText("still in the Outline");

  // The canvas's width, not the window's, is the screen's, as preview widths set it.
  const heading = canvas(page).locator('[data-puck-component="Heading-features"]').locator("h2");
  await page.getByRole("button", { name: "Tablet", exact: true }).click();
  await expect(heading).toBeVisible();
  await page.getByRole("button", { name: "Phone", exact: true }).click();
  await expect(heading).toBeHidden();
  await page.getByRole("button", { name: "Full width", exact: true }).click();
  await hideOn.getByLabel("Computers (1024px and wider)").check();

  await publishInEditor(page);
  await expect(shown(page, "Published.", { exact: true })).toBeVisible();
  expect(readSiteFile("content/pages/index.json")).toMatch(/"className": "[^"]*\bmax-sm:hidden lg:hidden"/);
});

test("runs the site's blocks in a sandbox in goodfellow dev too, away from the files on disk", async ({ page }) => {
  await openPageEditor(page, "/about", "About us");
  await expectSandboxed(page);
});

test("styles a block with its Style settings, kept as Tailwind classes beside its own", async ({ page }) => {
  await openPageEditor(page, "/", "Welcome to my site");
  // At its corner, in its own padding, since its middle is its blocks'.
  await canvas(page)
    .locator('[data-puck-component="Section-features"]')
    .click({ position: { x: 4, y: 4 } });
  const style = editor(page).locator(".gfa-style-field:visible");
  await style.getByLabel("Other CSS classes").fill("shadow");
  await style.getByRole("button", { name: "Centered" }).click();
  await style
    .getByRole("group", { name: "Background color" })
    .getByRole("button", { name: "Subtle background" })
    .click();
  await style.getByRole("group", { name: "Space inside" }).getByLabel("All sides").selectOption("custom");
  await style
    .getByRole("group", { name: "Space inside" })
    .getByPlaceholder(/Your own size/)
    .fill("13px");
  await style.getByRole("group", { name: "Space around" }).getByLabel("Set each side").check();
  await style.getByRole("group", { name: "Space around" }).getByLabel("Top").selectOption("8");
  await style.getByLabel("Rounded corners").selectOption("xl");

  const section = canvas(page).locator('[data-puck-component="Section-features"]').locator("section").first();
  await expect(section).toHaveClass(/\bbg-muted\b/);
  await expect(section).toHaveCSS("padding-left", "13px");
  await publishInEditor(page);
  await expect(shown(page, "Published.", { exact: true })).toBeVisible();
  expect(readSiteFile("content/pages/index.json")).toContain(
    '"className": "shadow text-center bg-muted p-[13px] mt-8 rounded-xl"',
  );

  // A block with its own alignment keeps it, so its style offers none.
  await canvas(page).locator('[data-puck-component="Heading-features"]').click();
  await expect(editor(page).locator(".gfa-style-field:visible").getByText("Text size")).toBeVisible();
  await expect(editor(page).locator(".gfa-style-field:visible").getByRole("button", { name: "Centered" })).toHaveCount(
    0,
  );
});

test("moves a block by the handle in its toolbar", async ({ page }) => {
  await openPageEditor(page, "/", "Welcome to my site");
  await canvas(page).locator('[data-puck-component="Heading-hero"]').click();
  const handle = editor(page).getByRole("button", { name: "Drag to reorder" }).filter({ visible: true });
  const target = canvas(page).locator('[data-puck-component="Text-hero"]');
  const from = await handle.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error("Nothing to drag");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 10, { steps: 5 });
  // Below the text's middle, so the heading goes after it.
  await page.mouse.move(to.x + to.width / 2, to.y + to.height - 2, { steps: 20 });
  await expect(editor(page).locator('[class*="_DropZone-linePlaceholder_"]')).toBeVisible();
  await page.mouse.up();

  await publishInEditor(page);
  await expect(shown(page, "Published.", { exact: true })).toBeVisible();
  const saved = JSON.parse(readSiteFile("content/pages/index.json")) as {
    data: { content: { props: { content: { props: { id: string } }[] } }[] };
  };
  expect(saved.data.content[0]?.props.content.map((block) => block.props.id)).toEqual([
    "Text-hero",
    "Heading-hero",
    "Flex-hero",
  ]);
});
