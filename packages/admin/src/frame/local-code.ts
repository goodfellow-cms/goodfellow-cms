/**
 * The site's code, run in the page that has loaded it: the frame that runs
 * it for the admin panel, or tests. Never imported by the admin panel's own page.
 */
import {
  allPages,
  DRAWN_SLOT_ELEMENT,
  type GoodfellowConfig,
  type Page,
  pageView,
  renderedProblems,
  type SiteContent,
  type SiteProblem,
  sitePages,
} from "@goodfellow-cms/core";
import {
  createPuckConfigs,
  PageBody,
  PageContent,
  type PuckConfigs,
  preparePage,
  siteMetadata,
} from "@goodfellow-cms/react";
import type { ComponentConfig, ComponentData, Config, Fields } from "@puckeditor/core";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { type DrawTarget, MAX_RENDERED, type SiteCodeService } from "../site-code.js";

/** The block drawn in each slot's place, which only drawing has: its name can't be one of a site's. */
const DRAWN_SLOT_BLOCK = "__goodfellow_drawn_slot__";

/**
 * Marks the places drawing makes for slots, with a value made for each drawing (`drawingMark`), so a place the
 * block's own markup makes, such as Custom HTML's, is told apart and taken out: the editor puts a slot's blocks in
 * the place it finds.
 */
const DRAWN_MARK = "data-gf-drawn";
let drawingMark = "";

/** A block that draws nothing but an empty `DRAWN_SLOT_ELEMENT` with its slot's name. */
const drawnSlot = {
  fields: { slot: { type: "text" } },
  render: ({ slot }: { slot?: unknown }) =>
    createElement(DRAWN_SLOT_ELEMENT, { "data-slot": String(slot ?? ""), [DRAWN_MARK]: drawingMark }),
} as unknown as ComponentConfig;

/** Elements a drawing never gives an editor plugin: what would style, run, or change the plugin's page, not the block. */
const ACTIVE = "style, link, meta, base, script, object, embed";

const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";

/**
 * A drawing as an editor plugin gets it: only drawing's own places for slots, without the mark, and without what
 * would style or run in the plugin's page rather than draw the block (`ACTIVE`, `on…` attributes, frames' `srcdoc`),
 * as a block whose HTML is used as written (Custom HTML) can hold: Puck's editor shows such HTML in a sandboxed
 * frame, which a drawing has none of. A `<template>`'s content is a document fragment of its own, which queries don't
 * reach into, so each is cleaned the same way.
 */
export function cleanDrawing(root: Element | DocumentFragment, mark: string) {
  for (const place of [...root.querySelectorAll(DRAWN_SLOT_ELEMENT)]) {
    if (place.getAttribute(DRAWN_MARK) === mark) place.removeAttribute(DRAWN_MARK);
    else place.remove();
  }
  for (const element of [...root.querySelectorAll(ACTIVE)]) element.remove();
  for (const element of root.querySelectorAll("*")) {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      if (name.startsWith("on") || name === "srcdoc") element.removeAttribute(attribute.name);
    }
  }
  // Only HTML's templates have content: an SVG `<template>` is an element like any other, cleaned above.
  for (const template of root.querySelectorAll("template")) {
    if (template.namespaceURI === HTML_NAMESPACE) cleanDrawing((template as HTMLTemplateElement).content, mark);
  }
}

/** The block as it's drawn: each of its slots holding only the block that marks its place. */
function withSlotPlaces(block: ComponentData, config: ComponentConfig | undefined): ComponentData {
  const fields = (config?.fields ?? {}) as Record<string, { type?: string }>;
  const places = Object.entries(fields)
    .filter(([, field]) => field.type === "slot")
    .map(([slot]) => [slot, [{ type: DRAWN_SLOT_BLOCK, props: { id: `${String(block.props.id)}:${slot}`, slot } }]]);
  return { ...block, props: { ...block.props, ...Object.fromEntries(places) } };
}

/** The config a target's block is in, and the page it's on, with that block alone. */
function targetPage(configs: PuckConfigs, content: SiteContent, { kind, path, block }: DrawTarget) {
  const layout = kind === "header" || kind === "footer";
  const config = layout ? configs.layout : kind === "template" ? configs.template : configs.page;
  if (!config.components[block.type]) throw new Error(`The site has no block called ${block.type} here.`);
  // The page it's on, with this block alone: neither an item's page nor one blocks add, so it's drawn as it's edited.
  const found = allPages(content).find((page) => page.path === path);
  const root = layout ? (kind === "header" ? content.header : content.footer).data.root : found?.content.data.root;
  const page = {
    path,
    file: found?.file ?? "",
    content: {
      ...found?.content,
      version: found?.content.version ?? 1,
      data: { root: root ?? { props: {} }, content: [withSlotPlaces(block, config.components[block.type])] },
    },
  } as Page;
  return { config, page };
}

/** A copy of fields as JSON, as the site's description has them: what they say, without the code in them. */
function fieldsAsJson(fields: unknown): Record<string, unknown> {
  return JSON.parse(JSON.stringify(fields ?? {})) as Record<string, unknown>;
}

/** A block's fields as its props make them, as `blockFields()` describes. */
async function blockFields(configs: PuckConfigs, content: SiteContent, target: DrawTarget) {
  const { config, page } = targetPage(configs, content, target);
  const component = config.components[target.block.type] as ComponentConfig;
  const fields = (component.fields ?? {}) as Fields;
  if (!component.resolveFields) return fieldsAsJson(fields);
  // With the page's site, as the editor gives Puck it, so a block reads Site settings as it does there.
  const prepared = await preparePage({ ...configs, page: config as Config }, content, page);
  const resolved = await component.resolveFields(
    target.block as never,
    {
      changed: {},
      fields,
      lastFields: fields,
      lastData: null,
      metadata: siteMetadata(prepared.site),
      appState: {} as never,
      parent: null,
    } as never,
  );
  return fieldsAsJson(resolved);
}

/** One block drawn as the site draws it, in the page at its address, as `drawBlock()` describes. */
async function drawBlock(configs: PuckConfigs, content: SiteContent, target: DrawTarget) {
  const { config, page } = targetPage(configs, content, target);
  const prepared = await preparePage({ ...configs, page: config }, content, page);
  const container = document.createElement("div");
  const reactRoot = createRoot(container);
  const mark = crypto.randomUUID();
  try {
    // Rendered at once (`flushSync()`), so no other drawing changes the mark meanwhile.
    drawingMark = mark;
    flushSync(() =>
      reactRoot.render(
        createElement(PageContent, {
          // Without the photo credits pages end with: they're the page's, not the block's.
          site: { ...prepared.site, credits: [] },
          pageConfig: prepared.pageConfig,
          page: prepared.data,
        }),
      ),
    );
    cleanDrawing(container, mark);
    // The block alone, without the element Puck puts the page's blocks in.
    const main = container.querySelector("main");
    const zone = main?.children.length === 1 ? main.firstElementChild : null;
    const bare = zone?.tagName === "DIV" && zone.attributes.length === 0;
    return (bare ? zone : main)?.innerHTML ?? "";
  } finally {
    reactRoot.unmount();
  }
}

/** The site's code run here, in the page that has loaded it: the frame, or tests. */
export function localSiteCode(config: GoodfellowConfig): SiteCodeService {
  const configs = createPuckConfigs(config);
  let drawing: PuckConfigs | undefined;
  return {
    async sitePages(content, today) {
      return sitePages(content, today, config.blocks);
    },
    async pageView(page, content, today) {
      return pageView(page, content, today, config.blocks);
    },
    async renderedProblems(content, targets, today) {
      if (targets.length === 0 || typeof document === "undefined") return [];
      const container = document.createElement("div");
      const root = createRoot(container);
      const problems: SiteProblem[] = [];
      try {
        for (const { page, file } of targets.slice(0, MAX_RENDERED)) {
          try {
            // As builds show it, with its added pages' links on the block they're for.
            const view = pageView(page, content, today, config.blocks);
            const prepared = await preparePage(configs, content, view ? { ...page, view } : page);
            flushSync(() =>
              root.render(
                createElement(PageBody, {
                  site: prepared.site,
                  pageConfig: prepared.pageConfig,
                  layoutConfig: prepared.layoutConfig,
                  page: prepared.data,
                  header: prepared.header,
                  footer: prepared.footer,
                }),
              ),
            );
            problems.push(...renderedProblems({ html: container.innerHTML, path: page.path, file }));
          } catch {
            // Left out: the editor's preview shows what's wrong with the page.
          }
        }
      } finally {
        root.unmount();
      }
      return problems;
    },
    async drawBlock(content, target) {
      if (typeof document === "undefined") throw new Error("Blocks are drawn only in a browser.");
      drawing ??= createPuckConfigs({ ...config, blocks: { ...config.blocks, [DRAWN_SLOT_BLOCK]: drawnSlot } });
      return drawBlock(drawing, content, target);
    },
    async blockFields(content, target) {
      return blockFields(configs, content, target);
    },
  };
}
