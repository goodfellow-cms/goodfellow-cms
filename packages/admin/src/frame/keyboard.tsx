/**
 * The page editor without a mouse. Puck adds blocks and moves them only by
 * dragging, and draws its Blocks and Outline tabs and the blocks on the
 * canvas as things only a pointer can choose. Here:
 *
 * - each block in the list has an Add button, and Enter or Space on the
 *   block adds it too, after the chosen block or at the end of the page;
 * - Enter or Space on a block on the canvas chooses it, and the chosen
 *   block's settings start with Move up and Move down;
 * - Puck's tabs can be reached with Tab and opened with Enter or Space;
 * - blocks on the canvas are named by their kind, "Text block", not by
 *   every word they hold.
 */
import {
  type ComponentData,
  type Config,
  createUsePuck,
  type PuckApi,
  type UiState,
  useGetPuck,
} from "@puckeditor/core";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { announce } from "../announce.js";
import { type Translate, useStrings } from "../strings.js";

/** Puck's zone for the blocks at the top level of what's edited. */
export const ROOT_ZONE = "root:default-zone";

/** The attribute on each block list item's own content, naming the block it adds. */
export const BLOCK_ATTRIBUTE = "data-gf-add-block";

/** The id of the hidden words that say how to add a block from the list. */
export const ADD_HINT_ID = "gf-add-block-hint";

const usePuck = createUsePuck();

/** Where a block is: its zone and its place in it. */
type ItemSelector = NonNullable<UiState["itemSelector"]>;

type Api = Pick<PuckApi, "appState" | "config" | "getItemById" | "getItemBySelector">;

/** A block's name in the editor's language. */
export function blockLabel(config: Config, type: string): string {
  return config.components[type]?.label ?? type;
}

type SlotField = {
  type?: string;
  allow?: string[];
  disallow?: string[];
  objectFields?: Record<string, SlotField>;
  arrayFields?: Record<string, SlotField>;
};

/** Finds a slot field by its zone path, traversing `objectFields` and `arrayFields` for nested slots. */
function slotField(fields: Record<string, SlotField> | undefined, path: string): SlotField | undefined {
  let current: SlotField | undefined;
  let map = fields;
  for (const segment of path.split(".")) {
    const bracket = segment.indexOf("[");
    const key = bracket === -1 ? segment : segment.slice(0, bracket);
    current = map?.[key];
    if (!current) return undefined;
    map = current.type === "object" ? current.objectFields : current.type === "array" ? current.arrayFields : undefined;
  }
  return current;
}

/** Reads a slot field by its zone path, such as `inner.body` or `columns[1].content`. */
function slotValue(props: unknown, path: string): unknown {
  return path
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], props);
}

/** Whether a slot zone (`parentId:slot`) takes blocks of `type`, by its slot field's `allow` and `disallow`. */
function zoneTakes(api: Api, zone: string, type: string): boolean {
  if (zone === ROOT_ZONE) return true;
  const split = zone.lastIndexOf(":");
  const parent = api.getItemById(zone.slice(0, split));
  if (!parent) return false;
  const field = slotField(
    api.config.components[parent.type]?.fields as Record<string, SlotField> | undefined,
    zone.slice(split + 1),
  );
  if (field?.type !== "slot") return false;
  // Match Puck's `isComponentAllowed`: when `disallow` is set, reject only entries not overridden by `allow`;
  // otherwise `allow` restricts to its entries alone.
  if (field.disallow) return !field.disallow.includes(type) || Boolean(field.allow?.includes(type));
  if (field.allow) return field.allow.includes(type);
  return true;
}

/**
 * Where a block added from the list goes: just after the chosen block, beside it in its Section or column, if
 * that takes blocks of its kind; otherwise at the end of the page.
 */
export function placeForNewBlock(api: Api, type: string): Required<ItemSelector> {
  const chosen = api.appState.ui.itemSelector;
  if (chosen?.zone && zoneTakes(api, chosen.zone, type)) return { zone: chosen.zone, index: chosen.index + 1 };
  return { zone: ROOT_ZONE, index: api.appState.data.content.length };
}

/** Adds a block of `type` where `placeForNewBlock()` says, chooses it so its settings show, and says so. */
export function addBlock(getPuck: () => PuckApi, type: string, t: Translate): void {
  const api = getPuck();
  if (!api.getPermissions({ type }).insert) return;
  const place = placeForNewBlock(api, type);
  api.dispatch({ type: "insert", componentType: type, destinationZone: place.zone, destinationIndex: place.index });
  api.dispatch({ type: "setUi", ui: { itemSelector: place } });
  // Puck gives the block its id; blocks that work out their content, as dragging one in would, do so now.
  const added = getPuck().getItemBySelector(place);
  if (added) api.resolveDataById(added.props.id, "insert");
  announce(t("editor.blockAdded", { block: blockLabel(api.config, type) }));
}

/** The zone's blocks, by the chosen block's selector. */
function zoneLength(api: Api, zone: string): number {
  if (zone === ROOT_ZONE) return api.appState.data.content.length;
  const split = zone.lastIndexOf(":");
  const parent = api.getItemById(zone.slice(0, split)) as ComponentData | undefined;
  const blocks = parent && slotValue(parent.props, zone.slice(split + 1));
  return Array.isArray(blocks) ? blocks.length : 0;
}

/** Moves the block at `selector` one place up (-1) or down (1) in its zone, keeping it chosen. */
export function moveBlock(api: PuckApi, selector: Required<ItemSelector>, by: -1 | 1, t: Translate): void {
  const total = zoneLength(api, selector.zone);
  const to = selector.index + by;
  if (to < 0 || to >= total) return;
  api.dispatch({ type: "reorder", sourceIndex: selector.index, destinationIndex: to, destinationZone: selector.zone });
  api.dispatch({ type: "setUi", ui: { itemSelector: { zone: selector.zone, index: to } } });
  announce(t("editor.blockMoved", { position: String(to + 1), total: String(total) }));
}

/** The Add button in each block list item, beside the block's icon and name. */
export function AddBlockButton({ name }: { name: string }) {
  const t = useStrings();
  const getPuck = useGetPuck();
  const puck = getPuck();
  if (!puck.getPermissions({ type: name }).insert) return null;
  return (
    <button
      type="button"
      className="gfa-add-block"
      // Keyboards add the block with Enter or Space on the list item itself, so this button isn't a second stop.
      tabIndex={-1}
      aria-hidden="true"
      title={t("editor.addBlock", { block: blockLabel(puck.config, name) })}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        addBlock(getPuck, name, t);
      }}
    >
      <Plus size={14} aria-hidden="true" />
    </button>
  );
}

/** The hidden words that block list items point screen readers to. */
export function AddBlockHint() {
  const t = useStrings();
  return (
    <span id={ADD_HINT_ID} hidden>
      {t("editor.addBlockHint")}
    </span>
  );
}

/** Move up and Move down, at the top of the chosen block's settings. */
export function MoveButtons({ selector }: { selector: ItemSelector | null | undefined }) {
  const t = useStrings();
  const getPuck = useGetPuck();
  // Drawn again as blocks are added, moved, or taken out, so the buttons know where the chosen block is.
  usePuck((state) => state.appState.data);
  if (!selector?.zone) return null;
  const chosen = { zone: selector.zone, index: selector.index };
  const puck = getPuck();
  const item = puck.getItemBySelector(chosen);
  if (!item || !puck.getPermissions({ item }).drag) return null;
  const total = zoneLength(puck, chosen.zone);
  return (
    <fieldset className="gfa-move-block" aria-label={t("editor.moveGroup")}>
      <button
        type="button"
        className="gfa-move-block-button"
        // aria-disabled, not disabled, so focus stays on the button after the last move.
        aria-disabled={chosen.index <= 0 || undefined}
        onClick={() => chosen.index > 0 && moveBlock(getPuck(), chosen, -1, t)}
      >
        <ArrowUp size={14} aria-hidden="true" />
        {t("editor.moveUp")}
      </button>
      <button
        type="button"
        className="gfa-move-block-button"
        aria-disabled={chosen.index >= total - 1 || undefined}
        onClick={() => chosen.index < total - 1 && moveBlock(getPuck(), chosen, 1, t)}
      >
        <ArrowDown size={14} aria-hidden="true" />
        {t("editor.moveDown")}
      </button>
    </fieldset>
  );
}

/** Puck's `fields` override, with Move up and Move down before a block's own settings. */
interface FieldsProps {
  children: ReactNode;
  itemSelector?: ItemSelector | null;
  fields?: Partial<Record<string, ReactNode>>;
}

export function withMoveButtons(inner?: (props: FieldsProps) => ReactNode) {
  return function FieldsWithMoveButtons(props: FieldsProps) {
    return (
      <>
        <MoveButtons selector={props.itemSelector} />
        {inner ? inner(props) : props.children}
      </>
    );
  };
}

/** Whether a key press is meant to press what's focused. */
function isPress(event: KeyboardEvent): boolean {
  return (event.key === "Enter" || event.key === " ") && !event.altKey && !event.ctrlKey && !event.metaKey;
}

/** Puck's tab buttons (its Blocks and Outline tabs), which it draws as plain elements with click handlers. */
const TAB_SELECTOR = '[class*="_NavItem-link_"]';
/** Puck's chosen tab. */
const ACTIVE_TAB_CLASS = "_NavItem--active_";

/**
 * Makes Puck's tabs and canvas blocks usable from the keyboard, in `root` (the editor's document): tabs become
 * focusable buttons, blocks are named by their kind, and Enter or Space presses a tab, adds a block from the
 * list, or chooses a block on the canvas. Returns a function that stops it.
 */
export function enhanceEditor(root: Document, getPuck: () => PuckApi, t: Translate): () => void {
  const label = () => {
    const puck = getPuck();
    for (const tab of root.querySelectorAll<HTMLElement>(TAB_SELECTOR)) {
      if (tab.getAttribute("role") !== "button") tab.setAttribute("role", "button");
      if (tab.getAttribute("tabindex") !== "0") tab.setAttribute("tabindex", "0");
      const pressed = String(Boolean(tab.closest("li")?.className.includes(ACTIVE_TAB_CLASS)));
      if (tab.getAttribute("aria-pressed") !== pressed) tab.setAttribute("aria-pressed", pressed);
    }
    for (const block of root.querySelectorAll<HTMLElement>("[data-puck-component]")) {
      const item = puck.getItemById(block.getAttribute("data-puck-component") ?? "");
      if (!item) continue;
      const name = t("editor.canvasBlock", { block: blockLabel(puck.config, item.type) });
      if (block.getAttribute("aria-label") !== name) block.setAttribute("aria-label", name);
    }
    for (const content of root.querySelectorAll<HTMLElement>(`[${BLOCK_ATTRIBUTE}]`)) {
      const item = content.closest<HTMLElement>("[data-puck-drawer-item]");
      // Only the list item that takes focus (Puck draws a second copy behind each, for dragging).
      if (item?.getAttribute("tabindex") !== "0") continue;
      const name = blockLabel(puck.config, content.getAttribute(BLOCK_ATTRIBUTE) ?? "");
      if (item.getAttribute("aria-label") !== name) item.setAttribute("aria-label", name);
      if (item.getAttribute("aria-describedby") !== ADD_HINT_ID) item.setAttribute("aria-describedby", ADD_HINT_ID);
    }
  };

  let frame: number | undefined;
  const schedule = () => {
    if (frame !== undefined) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      label();
    });
  };
  label();
  const observer = new MutationObserver(schedule);
  observer.observe(root.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });

  const onKeyDown = (event: KeyboardEvent) => {
    if (!isPress(event) || event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    if (!target || target.isContentEditable) return;
    if (target.matches(TAB_SELECTOR)) {
      event.preventDefault();
      target.click();
      return;
    }
    if (target.matches("[data-puck-drawer-item]")) {
      const type = target.querySelector(`[${BLOCK_ATTRIBUTE}]`)?.getAttribute(BLOCK_ATTRIBUTE);
      if (!type) return;
      event.preventDefault();
      addBlock(getPuck, type, t);
      return;
    }
    const id = target.getAttribute("data-puck-component");
    if (id) {
      const selector = getPuck().getSelectorForId(id);
      if (!selector) return;
      event.preventDefault();
      getPuck().dispatch({ type: "setUi", ui: { itemSelector: selector } });
    }
  };
  root.addEventListener("keydown", onKeyDown);

  return () => {
    observer.disconnect();
    if (frame !== undefined) cancelAnimationFrame(frame);
    root.removeEventListener("keydown", onKeyDown);
  };
}

/** `enhanceEditor()` for as long as the component using it is drawn inside Puck. */
export function useKeyboardEditor(): void {
  const getPuck = useGetPuck();
  const t = useStrings();
  const text = useRef(t);
  text.current = t;
  useEffect(() => enhanceEditor(document, getPuck, (key, values) => text.current(key, values)), [getPuck]);
}
