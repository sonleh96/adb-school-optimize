/**
 * The square style, after the US Climate Vulnerability Index's methodology page (Son, 4 December 2026): square corners,
 * hairlines instead of soft shadows, Open Sans with the product's name in a serif, a deep navy title band on the public
 * pages and the charts page, and a bar of pages under the public masthead.
 * Failure modes, each with the test that catches it:
 *  1. A rounded card, panel, button or pill, or a soft drop shadow, comes back on some page or in an open card or menu
 *                                                                 -> "nothing on ... is rounded or casts a soft shadow"
 *  2. The bar of pages is missing on a wide screen, marks no page or the wrong one, says Open the list twice there,
 *     wraps or barely fits where it first shows, or stays on a phone where it does not fit
 *                                                                  -> "the bar of pages ..."
 *  3. Text on the deep navy title band is too faint to read        -> "the title band's words ..."
 *  4. The text is not set in Open Sans, or the product's name not in the serif, because a font variable is missing
 *                                                                  -> "the text is set in Open Sans ..."
 *  5. The method page's leave-one-part-out chart has words fainter than 4.5 to 1, or squares whose outline or fill
 *     is fainter than 3 to 1, on its panel                          -> "the leave-one-part-out chart ..."
 */
import type { Page } from "@playwright/test";

import { HOME } from "../lib/home/copy";
import { METHOD, PUBLIC_PAGES } from "../lib/home/pages";
import { contrastRatio } from "../lib/screening/contrast";
import { LAYOUT } from "../lib/screening/copy/words";

import { expect, openWorkspace, test } from "./screening-helpers";

const PUBLIC = ["/", ...Object.values(PUBLIC_PAGES).map((p) => p.href)];
const hexOf = (rgb: string) =>
  `#${(rgb.match(/[\d.]+/g) ?? [])
    .slice(0, 3)
    .map((v) => Math.round(Number(v)).toString(16).padStart(2, "0"))
    .join("")}`;

/**
 * Every shown element, ::before or ::after, and SVG rectangle whose corners are rounded and that is not a circle, and
 * every soft shadow, as "tag.class radius|shadow". A soft shadow is one that blurs over 16 px: a menu's short drop under
 * its hairline is the most the style allows. A circle (a map dot, a rank badge, a radio) is allowed, and so are the
 * three things meant to look like real objects: the phone around the homepage's screenshot (and the screen inside it),
 * the method details' layer switch, and the count on a filter button.
 */
function roundedOrRaised(page: Page) {
  return page.evaluate(() => {
    const ALLOWED = /_(phone|layerSwitch|filterCount)$/;
    const allowed = (e: Element | null) =>
      !!e &&
      String(e.getAttribute("class") ?? "")
        .split(" ")
        .some((c) => ALLOWED.test(c));
    const found: string[] = [];
    // An icon's rectangles are part of its drawing (a printer's tray), not a box on the page.
    for (const rect of document.querySelectorAll("svg:not(.lucide) rect")) {
      const rx = parseFloat(rect.getAttribute("rx") ?? "0") || parseFloat(getComputedStyle(rect).rx) || 0;
      const { width, height } = rect.getBoundingClientRect();
      if (rx > 0 && width > 0 && rx < Math.min(width, height) / 2 - 1) found.push(`svg rect rx ${rx}`);
    }
    for (const el of document.querySelectorAll<HTMLElement>("body *")) {
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      const style = getComputedStyle(el);
      // An element no one sees, such as a radio stretched invisibly over its label, has no shape to judge.
      if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) continue;
      const own =
        String(el.className).split(" ")[0] || el.getAttribute("type") || el.getAttribute("role") || "";
      const name = `${el.tagName.toLowerCase()}.${own} in ${String(el.parentElement?.className).split(" ")[0]}`;
      if (allowed(el) || allowed(el.parentElement)) continue;
      for (const pseudo of ["::before", "::after"]) {
        const part = getComputedStyle(el, pseudo);
        if (part.content === "none" || part.display === "none") continue;
        const r = parseFloat(part.borderTopLeftRadius) || 0;
        if (r > 0 && !part.borderTopLeftRadius.includes("%")) found.push(`${name}${pseudo} radius ${r}`);
      }
      // A radius in percent is of the box's own size: 50% on a square is a circle, on anything else a pill.
      const px = (value: string) =>
        value.includes("%")
          ? (parseFloat(value) / 100) * Math.min(box.width, box.height)
          : parseFloat(value) || 0;
      const radius = Math.max(
        px(style.borderTopLeftRadius),
        px(style.borderTopRightRadius),
        px(style.borderBottomLeftRadius),
        px(style.borderBottomRightRadius)
      );
      const circle =
        radius >= Math.min(box.width, box.height) / 2 - 1 && Math.abs(box.width - box.height) <= 2;
      if (radius > 0 && !circle) found.push(`${name} radius ${Math.round(radius)}`);
      if (style.boxShadow !== "none")
        for (const shadow of style.boxShadow.split(/,(?![^(]*\))/)) {
          const lengths = shadow.replace(/rgba?\([^)]*\)/, "").match(/-?[\d.]+px/g) ?? [];
          const blur = parseFloat(lengths[2] ?? "0");
          if (!shadow.includes("inset") && blur > 16) found.push(`${name} shadow ${shadow.trim()}`);
        }
    }
    return [...new Set(found)];
  });
}

for (const path of PUBLIC)
  test(`nothing on ${path} is rounded or casts a soft shadow`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    expect(await roundedOrRaised(page)).toEqual([]);
  });

test("nothing on the list is rounded or casts a soft shadow, with a card and Help open", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWorkspace(page);
  await page.locator("ol[aria-label='The list'] button").first().click();
  await expect(page.locator("[data-slot=school-card]")).toBeVisible();
  await page.locator("[data-region=help-button]:visible").click();
  await expect(page.locator("#screening-help-menu")).toBeVisible();
  expect(await roundedOrRaised(page)).toEqual([]);
});

test("nothing is rounded or casts a soft shadow with method details on, a guide open, or the export sheet out", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWorkspace(page, "?analyst=1&guide=start");
  await expect(page.getByTestId("guide-rail")).toBeVisible();
  expect(await roundedOrRaised(page), "method details and the guides").toEqual([]);
  await page.getByTestId("guide-rail").locator("button[data-guide]").first().click();
  expect(await roundedOrRaised(page), "a guide's step").toEqual([]);
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: /^Download or print/ })
    .filter({ visible: true })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await roundedOrRaised(page), "the export sheet").toEqual([]);
});

test("nothing on the charts page is rounded or casts a soft shadow", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/explore");
  await expect(page.locator("figure[data-part] svg circle").first()).toBeVisible({ timeout: 45_000 });
  expect(await roundedOrRaised(page)).toEqual([]);
});

for (const href of [...Object.values(PUBLIC_PAGES).map((p) => p.href), "/explore"])
  test(`the bar of pages lists the public pages on a wide screen and marks the one on ${href}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(href);
    const bar = page.getByRole("navigation", { name: HOME.siteNav });
    await expect(bar).toBeVisible();
    const links = bar.getByRole("link");
    expect(await links.evaluateAll((all) => all.map((a) => a.getAttribute("href")))).toEqual([
      PUBLIC_PAGES.method.href,
      PUBLIC_PAGES.guide.href,
      "/explore",
      PUBLIC_PAGES.changes.href,
      PUBLIC_PAGES.about.href,
      "/screening",
    ]);
    // Privacy is in the footer alone, so the bar marks nothing there.
    const marked = bar.locator("[aria-current=page]");
    await expect(marked).toHaveCount(href === PUBLIC_PAGES.privacy.href ? 0 : 1);
    if (href !== PUBLIC_PAGES.privacy.href) await expect(marked).toHaveAttribute("href", href);
    // The masthead says Open the list once: the bar's own takes the place of the button beside the brand.
    await expect(page.getByRole("banner").getByRole("link", { name: HOME.open })).toHaveCount(1);
  });

test("the bar of pages fits on one line with room to spare where it first shows, at 1180 px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1180, height: 800 });
  await page.goto(PUBLIC_PAGES.about.href);
  const bar = page.getByRole("navigation", { name: HOME.siteNav });
  await expect(bar).toBeVisible();
  // Measured in Open Sans, not the fallback face it shows in until the font arrives.
  await page.evaluate(() => document.fonts.ready);
  const fit = await bar.evaluate((nav) => {
    const row = nav.firstElementChild as HTMLElement;
    const style = getComputedStyle(row);
    const inner = row.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const tops = [...nav.querySelectorAll("a")].map((a) => Math.round(a.getBoundingClientRect().top));
    const used = [...row.children].reduce((sum, child) => sum + child.getBoundingClientRect().width, 0);
    return { lines: new Set(tops).size, spare: inner - used };
  });
  expect(fit.lines).toBe(1);
  // Text sets wider on some systems (CI's Linux by about 5 percent here), so the bar must fit with room, not just fit.
  expect(fit.spare).toBeGreaterThanOrEqual(80);
});

test("the bar of pages gives way on a phone, and the masthead keeps Open the list", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(PUBLIC_PAGES.about.href);
  await expect(page.getByRole("navigation", { name: HOME.siteNav })).toBeHidden();
  const open = page.getByRole("banner").getByRole("link", { name: HOME.open });
  await expect(open).toHaveCount(1);
  await expect(open).toBeVisible();
});

for (const path of [PUBLIC_PAGES.about.href, "/explore"])
  test(`the title band's words on ${path} read at 4.5 to 1 or better`, async ({ page }) => {
    await page.goto(path);
    const title = page.getByRole("heading", { level: 1 });
    await expect(title).toBeVisible({ timeout: 45_000 });
    const pairs = await title.evaluate((h1) => {
      const band = h1.parentElement!.closest("header, div")!;
      let bg = "";
      for (let el: Element | null = h1; el; el = el.parentElement) {
        const color = getComputedStyle(el).backgroundColor;
        if (color !== "rgba(0, 0, 0, 0)" && color !== "transparent") {
          bg = color;
          break;
        }
      }
      return [...band.querySelectorAll("h1, p")].map((el) => ({
        text: el.textContent,
        fg: getComputedStyle(el).color,
        bg,
      }));
    });
    expect(pairs.length).toBeGreaterThan(1);
    for (const { text, fg, bg } of pairs)
      expect(contrastRatio(hexOf(fg), hexOf(bg)), text ?? "").toBeGreaterThanOrEqual(4.5);
  });

test("the text is set in Open Sans and the product's name in the serif, on a public page and the list", async ({
  page,
}) => {
  const fonts = () =>
    page.evaluate(
      (name) => ({
        body: getComputedStyle(document.querySelector("main p")!).fontFamily,
        name: [...document.querySelectorAll("header p, header h1")]
          .filter((el) => el.textContent === name && el.getBoundingClientRect().width > 0)
          .map((el) => getComputedStyle(el).fontFamily)[0],
      }),
      LAYOUT.productName
    );
  await page.goto(PUBLIC_PAGES.about.href);
  let set = await fonts();
  expect(set.body).toMatch(/Open Sans/);
  expect(set.name).toMatch(/Newsreader/);
  await openWorkspace(page);
  set = await page.evaluate(() => ({
    body: getComputedStyle(document.querySelector("ol[aria-label='The list'] button")!).fontFamily,
    name: [...document.querySelectorAll("h1")]
      .filter((el) => el.getBoundingClientRect().width > 0)
      .map((el) => getComputedStyle(el).fontFamily)[0],
  }));
  expect(set.body).toMatch(/Open Sans/);
  expect(set.name).toMatch(/Newsreader/);
});

test("the leave-one-part-out chart's words read at 4.5 to 1 and its squares show at 3 to 1 on the panel", async ({
  page,
}) => {
  await page.goto(PUBLIC_PAGES.method.href);
  const rows = page.getByRole("region", { name: METHOD.tested.title }).getByRole("listitem");
  await expect(rows.first()).toBeVisible();
  const colours = await rows.evaluateAll((items) => {
    const panel = getComputedStyle(items[0].closest("ul")!.parentElement!.parentElement!).backgroundColor;
    return {
      panel,
      words: items.flatMap((li) =>
        [...li.children]
          .filter((el) => el.getAttribute("aria-hidden") !== "true")
          .map((el) => getComputedStyle(el).color)
      ),
      titles: [...items[0].closest("ul")!.parentElement!.parentElement!.querySelectorAll("h3")].map(
        (h) => getComputedStyle(h).color
      ),
      outlines: items.flatMap((li) =>
        [...li.querySelectorAll("[aria-hidden=true] > span")].map(
          (cell) => getComputedStyle(cell).borderTopColor
        )
      ),
      fills: items.flatMap((li) =>
        [...li.querySelectorAll("[aria-hidden=true] > [data-kept]")].map(
          (cell) => getComputedStyle(cell).backgroundColor
        )
      ),
    };
  });
  expect(colours.words.length).toBeGreaterThan(20);
  expect(colours.fills.length).toBeGreaterThan(100);
  const bg = hexOf(colours.panel);
  for (const fg of new Set([...colours.words, ...colours.titles]))
    expect(contrastRatio(hexOf(fg), bg), `text ${fg}`).toBeGreaterThanOrEqual(4.5);
  for (const edge of new Set([...colours.outlines, ...colours.fills]))
    expect(contrastRatio(hexOf(edge), bg), `square ${edge}`).toBeGreaterThanOrEqual(3);
});
