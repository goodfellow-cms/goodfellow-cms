/**
 * Whether an SVG is already as the admin panel's `cleanSvg()` leaves one,
 * checked without a DOM, for what's sent to a server rather than uploaded
 * through the admin panel: a server can't trust that the browser cleaned it.
 * Strict where the browser's parser and htmlparser2 could read a file
 * differently: anything a cleaned file never has (a doctype and the entities it
 * could declare, comments, processing instructions other than the XML
 * declaration, prefixed elements, other namespaces) makes it unclean.
 */
import type { AnyNode, Element } from "domhandler";
import { parseDocument, Tokenizer } from "htmlparser2";
// From the main entry, which the server's and Node's builds share rather than bundling copies of.
import {
  cleanedSvgAttribute,
  cssWithoutOutsideAddresses,
  extensionOf,
  type FileChange,
  fileName,
  isSafeFontFile,
  keepsSvgElement,
  MEDIA_DIR,
  mediaKind,
  SVG_NAMESPACE,
  startsAsMarkup,
  XLINK_NAMESPACE,
  XML_NAMESPACE,
  XMLNS_NAMESPACE,
} from "./index.js";

/** Each prefix an element's attributes may use, and the namespace it must name. */
const PREFIXES: Record<string, string> = { xml: XML_NAMESPACE, xmlns: XMLNS_NAMESPACE, xlink: XLINK_NAMESPACE };

function isElement(node: AnyNode): node is Element {
  return node.type === "tag" || node.type === "script" || node.type === "style";
}

/** Whether an element, and everything in it, is as cleaning leaves it, with `xlink` declared where it's in scope. */
function cleanElement(element: Element, xlink: boolean): boolean {
  if (element.name.includes(":")) return false;
  const declared = element.attribs.xmlns;
  if (declared !== undefined && declared !== SVG_NAMESPACE) return false;
  if (!keepsSvgElement(element.name, element.attribs.attributeName ?? null)) return false;
  let inScope = xlink;
  for (const [name, value] of Object.entries(element.attribs)) {
    if (name.startsWith("xmlns:")) {
      // Only the xlink prefix may be declared, and only as xlink.
      if (name !== "xmlns:xlink" || value !== XLINK_NAMESPACE) return false;
      inScope = true;
    }
  }
  for (const [name, value] of Object.entries(element.attribs)) {
    const colon = name.indexOf(":");
    const prefix = colon === -1 ? undefined : name.slice(0, colon);
    const localName = colon === -1 ? name : name.slice(colon + 1);
    if (prefix === "xlink" && !inScope) return false;
    const namespace = name === "xmlns" ? XMLNS_NAMESPACE : prefix === undefined ? null : PREFIXES[prefix];
    if (namespace === undefined) return false;
    const cleaned = cleanedSvgAttribute(element.name, name, localName, namespace, value);
    if (!cleaned.keep || cleaned.value !== value) return false;
  }
  for (const child of element.children) {
    if (isElement(child)) {
      if (!cleanElement(child, inScope)) return false;
    } else if (child.type === "cdata") {
      if (element.name !== "style") return false;
    } else if (child.type !== "text") {
      return false;
    }
  }
  if (element.name === "style") {
    const css = element.children
      .map((child) => (child.type === "text" ? child.data : child.type === "cdata" ? textOf(child) : ""))
      .join("");
    if (cssWithoutOutsideAddresses(css) !== css) return false;
  }
  return true;
}

function textOf(node: AnyNode): string {
  if (node.type === "text") return node.data;
  return "children" in node ? (node.children as AnyNode[]).map(textOf).join("") : "";
}

/** The names the Encoding Standard gives UTF-8, which browsers read a declared encoding by. */
const UTF8_LABELS = new Set([
  "unicode-1-1-utf-8",
  "unicode11utf8",
  "unicode20utf8",
  "utf-8",
  "utf8",
  "x-unicode20utf8",
]);

/** Whether an XML declaration names UTF-8 as its encoding, or no encoding, which XML reads as UTF-8. */
function declaresUtf8(declaration: string): boolean {
  if (!/\bencoding\b/i.test(declaration)) return true;
  const encoding = /\bencoding\s*=\s*(["'])([^"']*)\1/i.exec(declaration)?.[2];
  return encoding !== undefined && UTF8_LABELS.has(encoding.trim().toLowerCase());
}

/** How deeply an SVG's elements may nest: drawings nest a few dozen deep at most. */
export const MAX_SVG_DEPTH = 256;

/**
 * Whether a file's elements nest deeper than `MAX_SVG_DEPTH`, counted from htmlparser2's tokens, which take time in
 * step with the file's length, before its parser, which takes longer the deeper they nest. Tags close as its parser
 * closes them in XML: a self-closing one at once, and a closing one together with any opened since its own opening
 * tag, where that's still open.
 */
function nestsTooDeeply(text: string): boolean {
  const open: string[] = [];
  let name = "";
  let tooDeep = false;
  const ignore = () => {};
  const tokenizer = new Tokenizer(
    { xmlMode: true, decodeEntities: true },
    {
      onopentagname(start, end) {
        name = text.slice(start, end);
      },
      onopentagend() {
        if (tooDeep) return;
        open.push(name);
        if (open.length > MAX_SVG_DEPTH) tooDeep = true;
      },
      onclosetag(start, end) {
        if (tooDeep) return;
        const at = open.lastIndexOf(text.slice(start, end));
        if (at !== -1) open.length = at;
      },
      onselfclosingtag() {
        // A self-closing element is as deep as one closed with its own tag, though nothing goes inside it.
        if (!tooDeep && open.length + 1 > MAX_SVG_DEPTH) tooDeep = true;
      },
      onattribdata: ignore,
      onattribentity: ignore,
      onattribend: ignore,
      onattribname: ignore,
      oncdata: ignore,
      oncomment: ignore,
      ondeclaration: ignore,
      onend: ignore,
      onprocessinginstruction: ignore,
      ontext: ignore,
      ontextentity: ignore,
    },
  );
  tokenizer.write(text);
  tokenizer.end();
  return tooDeep;
}

/**
 * Whether an SVG keeps only what draws it, as `cleanSvg()` would leave it:
 * one `svg` root in SVG's namespace, and nothing outside it but the XML
 * declaration and spaces.
 */
export function isCleanSvg(text: string): boolean {
  // A doctype could declare entities, which only the browser's parser would expand.
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) return false;
  // The check reads the file as UTF-8, so a browser must too: escape sequences switch some encodings' characters.
  if (text.includes("\u001b")) return false;
  if (nestsTooDeeply(text)) return false;
  const doc = parseDocument(text, { xmlMode: true, decodeEntities: true });
  const declaration = doc.children[0];
  if (declaration?.type === "directive" && declaration.name === "?xml" && !declaresUtf8(declaration.data)) return false;
  const roots = doc.children.filter((node) => {
    if (node.type === "text") return node.data.trim() !== "";
    return !(node.type === "directive" && node.name === "?xml" && doc.children.indexOf(node) === 0);
  });
  const [root] = roots;
  if (roots.length !== 1 || !root || !isElement(root) || root.name !== "svg") return false;
  if (root.attribs.xmlns !== SVG_NAMESPACE) return false;
  return cleanElement(root, false);
}

/**
 * The paths of changes a server must refuse in the media library, as
 * `safeMediaChanges()` would in the admin panel: files that aren't a kind the
 * site can use by the name they're saved under (an `.html` page would run on
 * the site's address), and SVGs that aren't already clean. The admin panel
 * sends files it has cleaned, so only what skipped it is refused.
 */
export function unsafeMediaChanges(changes: readonly FileChange[]): string[] {
  return changes.flatMap((change) => {
    if (!change.path.startsWith(`${MEDIA_DIR}/`) || "delete" in change) return [];
    const name = fileName(change.path);
    if (!mediaKind(name)) return [change.path];
    if (mediaKind(name) === "font")
      return isSafeFontFile(change.path, "bytes" in change ? change.bytes : undefined) ? [] : [change.path];
    // A host may type a file by what it holds, so one that starts as a page would be one.
    if (extensionOf(name) !== "svg")
      return startsAsMarkup("bytes" in change ? change.bytes : change.content) ? [change.path] : [];
    const text = "bytes" in change ? utf8Text(change.bytes) : change.content;
    return text !== undefined && isCleanSvg(text) ? [] : [change.path];
  });
}

/** Bytes as UTF-8, without UTF-8's byte order mark, or `undefined` where they aren't UTF-8, as UTF-16's never are. */
function utf8Text(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}
