import { expect, type Page, test } from "@playwright/test";

// The starter with every registry block, built with `goodfellow build`, whose islands run with Preact: see
// scripts/start-preact-site.mjs.
const PAGE = "http://localhost:4415/registry/";

/** What the page loads besides its HTML, and what goes wrong in it. */
function watch(page: Page) {
  const scripts: string[] = [];
  const errors: string[] = [];
  page.on("response", (response) => {
    if (response.url().endsWith(".js")) scripts.push(response.url());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return { scripts, errors };
}

test.beforeEach(async ({ page }) => {
  // Giscus's script, as a stand-in that says it ran.
  await page.route("https://giscus.app/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: "document.querySelector('.giscus').textContent = 'Giscus ran';",
    }),
  );
});

test("runs the registry's blocks with Preact, not React", async ({ page }) => {
  const { scripts, errors } = watch(page);
  await page.goto(PAGE, { waitUntil: "networkidle" });
  const code = await Promise.all(scripts.map((url) => page.request.get(url).then((response) => response.text())));
  expect(code.join("\n")).not.toContain("__REACT_DEVTOOLS_GLOBAL_HOOK__");
  // Each island's ids carry its prefix, as React's do, so two FAQs never share one.
  const ids = await page.locator("main [id]").evaluateAll((elements) => elements.map((element) => element.id));
  expect(new Set(ids).size).toBe(ids.length);
  expect(errors).toEqual([]);
});

test("opens and closes the FAQs' answers, which keep saying which question they answer", async ({ page }) => {
  await page.goto(PAGE, { waitUntil: "networkidle" });
  const question = page.getByRole("button", { name: "Q one" });
  await question.click();
  await expect(page.getByText("Answer one.")).toBeVisible();
  await expect(question).toHaveAttribute("aria-expanded", "true");
  const answer = page.locator(`[id="${await question.getAttribute("aria-controls")}"]`);
  await expect(answer).toHaveAttribute("aria-labelledby", (await question.getAttribute("id")) ?? "");
  await question.click();
  await expect(page.getByText("Answer one.")).toBeHidden();
  // The second FAQ, an island of its own.
  await page.getByRole("button", { name: "Q three" }).click();
  await expect(page.getByText("Answer three.")).toBeVisible();
  await page.getByRole("button", { name: "Q one" }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("button", { name: "Q two" })).toBeFocused();
});

test("switches tabs with clicks and arrow keys", async ({ page }) => {
  await page.goto(PAGE, { waitUntil: "networkidle" });
  const second = page.getByRole("tab", { name: "Second tab" });
  await second.click();
  await expect(page.getByText("Second panel.")).toBeVisible();
  await expect(page.getByText("First panel.")).toBeHidden();
  await expect(page.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", (await second.getAttribute("id")) ?? "");
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByText("First panel.")).toBeVisible();
});

test("moves the image carousel with its buttons and arrow keys", async ({ page }) => {
  await page.goto(PAGE, { waitUntil: "networkidle" });
  const previous = page.locator('[data-slot="carousel-previous"]');
  await expect(previous).toBeDisabled();
  await page.locator('[data-slot="carousel-next"]').click();
  await expect(previous).toBeEnabled();
  await page.locator('[data-slot="carousel"]').focus();
  await page.keyboard.press("ArrowLeft");
  await expect(previous).toBeDisabled();
});

test("moves the slideshow on by itself, and stops it with its button", async ({ page }) => {
  await page.goto(PAGE, { waitUntil: "networkidle" });
  const dot = (n: number) => page.getByRole("button", { name: new RegExp(`^Show picture ${n}`) });
  await expect(dot(2)).toHaveAttribute("aria-current", "true", { timeout: 5_000 });
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await dot(3).click();
  await expect(dot(3)).toHaveAttribute("aria-current", "true");
  await page.waitForTimeout(2_500);
  await expect(dot(3)).toHaveAttribute("aria-current", "true");
});

test("keeps the slideshow moving once the pointer leaves a dot it clicked, and holds it for the keyboard", async ({
  page,
  browserName,
}) => {
  await page.goto(PAGE, { waitUntil: "networkidle" });
  const dot = (n: number) => page.getByRole("button", { name: new RegExp(`^Show picture ${n}`) });
  // Chrome and Firefox focus the button a click lands on, which mustn't hold the pictures still.
  await dot(3).click();
  await expect(dot(3)).toHaveAttribute("aria-current", "true");
  await page.getByRole("button", { name: "Q one" }).hover();
  await expect(dot(1)).toHaveAttribute("aria-current", "true", { timeout: 5_000 });
  // WebKit's Tab passes over buttons, as Safari's does unless it's set not to.
  if (browserName === "webkit") return;
  await dot(1).focus();
  await page.keyboard.press("Tab");
  await expect(dot(2)).toBeFocused();
  const current = async () =>
    (await Promise.all([1, 2, 3].map((n) => dot(n).getAttribute("aria-current")))).indexOf("true");
  const held = await current();
  await page.waitForTimeout(2_500);
  expect(await current()).toBe(held);
});

test("counts down, loads Giscus once, and runs custom HTML's scripts", async ({ page }) => {
  await page.goto(PAGE, { waitUntil: "networkidle" });
  const clock = page.locator(".gf-countdown");
  const before = await clock.innerText();
  await expect.poll(() => clock.innerText(), { timeout: 3_000 }).not.toBe(before);
  // Its own button stops it, named apart from the slideshow's.
  const numbers = clock.locator(".gf-countdown-units");
  await page.getByRole("button", { name: "Pause countdown" }).click();
  await expect(page.getByRole("button", { name: "Resume countdown" })).toBeVisible();
  const paused = await numbers.innerText();
  await page.waitForTimeout(1_500);
  expect(await numbers.innerText()).toBe(paused);
  await page.getByRole("button", { name: "Resume countdown" }).click();
  await expect.poll(() => numbers.innerText(), { timeout: 3_000 }).not.toBe(paused);
  await expect(page.locator(".giscus")).toHaveText("Giscus ran");
  await expect(page.locator('script[src^="https://giscus.app/"]')).toHaveCount(1);
  await expect(page.getByText("Script ran")).toBeVisible();
});
