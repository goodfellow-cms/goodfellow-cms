/**
 * What makes the built-in blocks that do something in the browser work: the
 * Code block's copy button, the Dark mode switch, the Search box, a menu's
 * submenus, the Gallery's lightbox, videos that play on their own, the
 * Announcement bar's close button, and the Form's questions that need one of
 * several boxes ticked. Each is a small script of its own rather than a React component, so a page that
 * uses them loads no React. The blocks render plain HTML marked with these
 * attributes, and `goodfellow build` adds a script only to the pages with
 * its attribute (`blockScriptsFor()`); Next.js sites, whose layout can't know
 * the page, have all of them in it.
 *
 * Each listens on the whole document rather than on its elements, and does
 * nothing a second time on a page that has it twice, so it works on what
 * Next.js's navigations add. They never move or remove the page's elements,
 * so Next.js's React, which may take over the page before or after they run,
 * keeps them. No imports but constants, since they run in visitors' browsers.
 */
import { COLOR_SCHEME_ATTRIBUTE, COLOR_SCHEME_STORAGE_KEY } from "./color-scheme.js";
import { MINISEARCH_MODULE, SEARCH_ENGINE_ATTRIBUTE, SEARCH_INDEX_DIR } from "./search.js";

/** On the Code block's copy button: copies the text of the `<pre>` in the `<figure>` it's in. */
export const COPY_ATTRIBUTE = "data-gf-copy";

/** On the copy button: what its live region says once it copied, for screen readers. */
export const COPIED_LABEL_ATTRIBUTE = "data-gf-copied-label";

/**
 * On the polite live region beside the copy button, which says the button's `COPIED_LABEL_ATTRIBUTE` for two seconds
 * after it copied. It's emptied first, a moment before, so a second copy is announced too: live regions read changes.
 */
export const COPY_STATUS_ATTRIBUTE = "data-gf-copy-status";

/** On the copy button for two seconds after it copied, which its icons show with `[[data-gf-copied]_&]:` classes. */
export const COPIED_ATTRIBUTE = "data-gf-copied";

/** On the Dark mode switch's `<button role="switch">` or `<select>`, which the script enables once it's running. */
export const DARK_MODE_ATTRIBUTE = "data-gf-dark-mode";

/** On the Dark mode switch once its script is running, so a menu can stay hidden until it shows the visitor's choice. */
export const DARK_MODE_READY_ATTRIBUTE = "data-gf-ready";

/**
 * On the Search box's `<search>`, with its words (`data-gf-no-results`,
 * `data-gf-unavailable`, `data-gf-found`) and the site's address (`data-gf-base`, which
 * `applyBasePath()` gives the base path, as `SiteLink` does in Next.js).
 * Inside it are the box, a polite live region (`[data-gf-search-status]`)
 * that says how many results there are, none included, `[data-gf-search-results]` with a
 * `[data-gf-search-message]` and a `[data-gf-search-list]`, which carries
 * the classes of the results' links, titles, and excerpts.
 */
export const SEARCH_BOX_ATTRIBUTE = "data-gf-search-box";

/**
 * On the arrow beside a menu's link that has a submenu, whose list comes right
 * after it with `SUBMENU_ATTRIBUTE`. `aria-expanded` says whether it's open,
 * and the list shows by it (the blocks' styles.css).
 */
export const SUBMENU_BUTTON_ATTRIBUTE = "data-gf-submenu-button";

/** On a menu's submenu, across the page, which is hidden until it's opened. */
export const SUBMENU_ATTRIBUTE = "data-gf-submenu";

/**
 * On a Gallery whose pictures open larger: each picture is a link to its file
 * (`LIGHTBOX_ITEM_ATTRIBUTE`), which opens without JavaScript too, and the
 * Gallery draws a `<dialog>` (`LIGHTBOX_DIALOG_ATTRIBUTE`) holding the
 * picture shown (`data-gf-lightbox-image`), its caption
 * (`data-gf-lightbox-caption`), and Close, Previous, and Next buttons
 * (`data-gf-lightbox-close`, `-previous`, `-next`).
 */
export const LIGHTBOX_ATTRIBUTE = "data-gf-lightbox";

/** On each picture's link in a Gallery whose pictures open larger. */
export const LIGHTBOX_ITEM_ATTRIBUTE = "data-gf-lightbox-item";

/** On the Gallery's `<dialog>` that shows a picture larger. */
export const LIGHTBOX_DIALOG_ATTRIBUTE = "data-gf-lightbox-dialog";

/** On a video that plays on its own, which it doesn't for visitors who ask for less motion. */
export const AUTOPLAY_ATTRIBUTE = "data-gf-autoplay";

/**
 * On an Announcement bar visitors can close, with what it says as a hash, so
 * a bar closed once stays closed until its message changes. Its close button
 * carries `ANNOUNCEMENT_CLOSE_ATTRIBUTE`.
 */
export const ANNOUNCEMENT_ATTRIBUTE = "data-gf-announcement";

/** On an Announcement bar's close button. */
export const ANNOUNCEMENT_CLOSE_ATTRIBUTE = "data-gf-announcement-close";

/**
 * On a Form question's `<fieldset>` of checkboxes, at least one of which must be ticked, with what the browser says
 * when none is, or nothing, for the browser's own words.
 */
export const ONE_OF_ATTRIBUTE = "data-gf-one-of";

/** Where the Announcement bars a visitor closed are kept, as their hashes. */
export const ANNOUNCEMENT_STORAGE_KEY = "goodfellow-closed-announcements";

/** How many closed bars are remembered; older ones are forgotten first. */
const CLOSED_ANNOUNCEMENTS = 20;

/**
 * A value as a script's literal, with nothing a page could read as markup:
 * `<` and `>` are escaped, as are the line separators JSON leaves in,
 * so it can't end the script it's written into.
 */
function scriptValue(value: unknown): string {
  return JSON.stringify(value).replace(
    /[<>\u2028\u2029]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

const q = scriptValue;

/** The Code block's copy button. */
export function copyScript(): string {
  return `(function(){if(window.__gfCopy)return;window.__gfCopy=1;var C=${q(COPY_ATTRIBUTE)},D=${q(COPIED_ATTRIBUTE)},L=${q(COPIED_LABEL_ATTRIBUTE)},S=${q(COPY_STATUS_ATTRIBUTE)};
document.addEventListener("click",function(e){var b=e.target&&e.target.closest?e.target.closest("["+C+"]"):null,f=b&&b.closest("figure"),p=f&&f.querySelector("pre");if(!p||!navigator.clipboard)return;navigator.clipboard.writeText(p.textContent||"").then(function(){var s=f.querySelector("["+S+"]");b.setAttribute(D,"");if(s){s.textContent="";clearTimeout(s.__gfSay);s.__gfSay=setTimeout(function(){s.textContent=b.getAttribute(L)||""},100)}clearTimeout(b.__gfCopied);b.__gfCopied=setTimeout(function(){b.removeAttribute(D);if(s){clearTimeout(s.__gfSay);s.textContent=""}},2000)},function(){})})})();`;
}

/**
 * The Dark mode switch: a switch between light and dark, or a menu that can
 * also follow the computer's setting. The page's `<html>` says what's shown
 * (`COLOR_SCHEME_ATTRIBUTE`), so every switch on the page agrees, and a
 * choice is kept for the next page, which `colorSchemeScript()` puts back
 * before it's shown, and for the site's other tabs.
 */
export function darkModeScript(): string {
  return `(function(){if(window.__gfDarkMode)return;window.__gfDarkMode=1;var d=document,r=d.documentElement,A=${q(COLOR_SCHEME_ATTRIBUTE)},K=${q(COLOR_SCHEME_STORAGE_KEY)},E=${q(DARK_MODE_ATTRIBUTE)},R=${q(DARK_MODE_READY_ATTRIBUTE)},m=matchMedia("(prefers-color-scheme: dark)");
function shown(){var v=r.getAttribute(A);return v==="light"||v==="dark"?v:"system"}
function apply(c){if(c==="system")r.removeAttribute(A);else r.setAttribute(A,c)}
function choose(c){try{if(c==="system")localStorage.removeItem(K);else localStorage.setItem(K,c)}catch(e){}apply(c)}
function sync(){var c=shown(),dark=c==="dark"||c==="system"&&m.matches;d.querySelectorAll("["+E+"]").forEach(function(e){e.disabled=false;e.setAttribute(R,"");if(e.tagName==="SELECT"){if(e.value!==c)e.value=c}else e.setAttribute("aria-checked",dark?"true":"false")})}
d.addEventListener("click",function(e){var b=e.target&&e.target.closest?e.target.closest("button["+E+"]"):null;if(b)choose(b.getAttribute("aria-checked")==="true"?"light":"dark")});
d.addEventListener("change",function(e){var s=e.target;if(s&&s.matches&&s.matches("select["+E+"]"))choose(s.value)});
addEventListener("storage",function(e){if(e.key===K)apply(e.newValue==="light"||e.newValue==="dark"?e.newValue:"system")});
m.addEventListener("change",sync);
new MutationObserver(sync).observe(r,{attributes:true,attributeFilter:[A]});
new MutationObserver(function(l){for(var i=0;i<l.length;i++)if(l[i].addedNodes.length)return sync()}).observe(d.body,{childList:true,subtree:true});
sync()})();`;
}

/**
 * The Search box: results as visitors type, from the site's Pagefind index,
 * which the build wrote, or MiniSearch's where the box says so
 * (`SEARCH_ENGINE_ATTRIBUTE`), whose module (`MINISEARCH_MODULE`) answers as
 * Pagefind's does. Pagefind searches the pages in the language
 * `<html lang>` says when it starts, so on a site in several languages it
 * starts again when a visitor moves to a page in another one without
 * loading a new page, as Next.js sites do. Pagefind's excerpts are escaped
 * text with the matches in `<mark>`; any other `<` or `>` is shown as text.
 * Where the module the box names can't be loaded, the other engine's is tried,
 * since a full-stack site that renders pages from its repository shows a new
 * setting before its next build has written that engine's files.
 */
export function searchScript(): string {
  return `(function(){if(window.__gfSearch)return;window.__gfSearch=1;var d=document,B=${q(SEARCH_BOX_ATTRIBUTE)},E=${q(SEARCH_ENGINE_ATTRIBUTE)},I=${q(`${SEARCH_INDEX_DIR}/pagefind.js`)},M=${q(MINISEARCH_MODULE)},L=null,U,G;
function base(s){return (s.getAttribute("data-gf-base")||"/").replace(/\\/?$/,"/")}
function module(s){return base(s)+(s.getAttribute(E)==="minisearch"?M:I)}
function ready(f){return f.options({baseUrl:"/"}).then(function(){return f})}
function load(u){var g=d.documentElement.lang;if(U!==u)L=null;U=u;if(L&&G!==g)L=L.then(function(f){return f.destroy().then(function(){return ready(f)})});G=g;if(!L){L=import(u).catch(function(e){var a=u.slice(-M.length)===M?u.slice(0,-M.length)+I:u.slice(0,-I.length)+M;return import(a).catch(function(){throw e})}).then(ready);L.catch(function(){if(U===u)L=null})}return L}
function marks(t){return String(t||"").split(/(<\\/?mark>)/).map(function(x){return /^<\\/?mark>$/.test(x)?x:x.replace(/</g,"&lt;").replace(/>/g,"&gt;")}).join("")}
function box(t){return t&&t.closest?t.closest("["+B+"]"):null}
function part(s,n){return s.querySelector("[data-gf-search-"+n+"]")}
function show(s,open){part(s,"results").hidden=!(open&&s.querySelector("input").value.trim())}
function status(s,t){var a=part(s,"status");if(a&&a.textContent!==t)a.textContent=t}
function count(s,c,id){var t=(s.getAttribute("data-gf-found")||"").replace("{count}",String(c));setTimeout(function(){if(id===s.__gfSearch)status(s,t)},0)}
function say(s,t){part(s,"list").replaceChildren();var m=part(s,"message");m.textContent=t;m.hidden=false}
function search(s){var q=s.querySelector("input").value.trim(),n=s.__gfSearch=(s.__gfSearch||0)+1;show(s,true);status(s,"");if(!q)return;var all=0;
load(module(s)).then(function(f){return f.debouncedSearch(q)}).then(function(r){if(!r||n!==s.__gfSearch)return null;all=r.results.length;return Promise.all(r.results.slice(0,8).map(function(x){return x.data()}))}).then(function(found){if(!found||n!==s.__gfSearch)return;if(!found.length)return count(s,0,n),say(s,(s.getAttribute("data-gf-no-results")||"").replace("{query}",q));
var u=part(s,"list"),at=base(s).slice(0,-1);part(s,"message").hidden=true;count(s,all,n);u.replaceChildren.apply(u,found.map(function(x){var li=d.createElement("li"),a=d.createElement("a"),t=d.createElement("span"),e=d.createElement("span");a.className=u.getAttribute("data-gf-link-class")||"";a.href=at+x.url;t.className=u.getAttribute("data-gf-title-class")||"";t.textContent=x.meta&&x.meta.title||x.url;e.className=u.getAttribute("data-gf-excerpt-class")||"";e.innerHTML=marks(x.excerpt);a.append(t,e);li.append(a);return li}))},function(){if(n===s.__gfSearch){status(s,"");say(s,s.getAttribute("data-gf-unavailable")||"")}})}
d.addEventListener("input",function(e){var s=box(e.target);if(s&&e.target.tagName==="INPUT")search(s)});
d.addEventListener("focusin",function(e){var s=box(e.target);if(s&&e.target.tagName==="INPUT")show(s,true)});
function leave(e){d.querySelectorAll("["+B+"]").forEach(function(s){if(!s.contains(e.target))show(s,false)})}
d.addEventListener("pointerdown",leave);d.addEventListener("focusin",leave);
d.addEventListener("keydown",function(e){if(e.key==="Escape")d.querySelectorAll("["+B+"]").forEach(function(s){show(s,false)})});
d.addEventListener("click",function(e){var a=e.target&&e.target.closest?e.target.closest("["+B+"] a"):null;if(a)show(box(a),false)});
d.querySelectorAll("["+B+"] input").forEach(function(i){if(i.value)search(box(i))})})();`;
}

/**
 * A menu's submenus: the arrow beside a link opens its submenu and closes it
 * again, for touch screens, which can't point without pressing, and the
 * keyboard. One closes as another opens, as focus or a press goes elsewhere,
 * once a link in it is followed, and on Escape, which gives focus back to its
 * arrow. Escape and the arrow also hide one that's open because the pointer
 * is over it, or was, as a tap leaves it, until the pointer comes back.
 * Escape in a dialog is the dialog's. One that would open past the screen's
 * edge is moved to fit, and again as the screen changes size.
 */
export function menuScript(): string {
  return `(function(){if(window.__gfMenu)return;window.__gfMenu=1;var d=document,B=${q(SUBMENU_BUTTON_ATTRIBUTE)},M=${q(SUBMENU_ATTRIBUTE)},X="data-gf-dismissed";d.documentElement.setAttribute("data-gf-menus","");
function near(t,a){return t&&t.closest?t.closest("["+a+"]"):null}
function fit(u){u.style.translate="";var r=u.getBoundingClientRect(),w=d.documentElement.clientWidth,x=Math.min(0,w-8-r.right);x=Math.max(x,8-r.left);if(x&&r.width)u.style.translate=x+"px"}
function set(b,o){b.setAttribute("aria-expanded",o?"true":"false");var u=b.nextElementSibling;if(u){if(o)fit(u);else u.style.translate=""}}
function close(keep){d.querySelectorAll("["+B+"][aria-expanded=true]").forEach(function(b){if(!keep||!b.parentNode.contains(keep))set(b,false)})}
d.addEventListener("click",function(e){var b=near(e.target,B);if(b){var o=b.getAttribute("aria-expanded")!=="true";close(b);set(b,o);if(o)b.parentNode.removeAttribute(X);else b.parentNode.setAttribute(X,"")}else close(near(e.target,M)&&e.target.closest("a")?null:e.target)});
// One the pointer opened stays once the keyboard is in it, wherever the pointer goes.
d.addEventListener("focusin",function(e){close(e.target);for(var u=near(e.target,M);u;u=near(u.parentNode,M)){var b=u.previousElementSibling;if(b&&b.hasAttribute(B)&&b.getAttribute("aria-expanded")!=="true")set(b,true)}});
d.addEventListener("keydown",function(e){var f=d.activeElement;if(e.key!=="Escape"||e.defaultPrevented||f&&f.closest&&f.closest("dialog"))return;var b=near(f,B),u=near(f,M);if(!b||b.getAttribute("aria-expanded")!=="true")b=u&&u.previousElementSibling;if(b&&b.hasAttribute(B)){set(b,false);b.focus()}else close();d.querySelectorAll("li:hover").forEach(function(l){if(l.querySelector("["+M+"]"))l.setAttribute(X,"")})});
function crossed(e){var t=e.target,l=t&&t.closest?t.closest("li"):null;while(l&&!l.contains(e.relatedTarget)){l.removeAttribute(X);var u=l.querySelector(":scope>["+M+"]");if(u&&e.type==="pointerover")fit(u);l=l.parentNode.closest("li")}}
d.addEventListener("pointerover",crossed);d.addEventListener("pointerout",crossed);
addEventListener("resize",function(){d.querySelectorAll("["+B+"][aria-expanded=true]").forEach(function(b){set(b,true)})})})();`;
}

/**
 * The Gallery's lightbox: a picture's link opens it larger in the Gallery's
 * `<dialog>`, with its caption, where the arrow keys, the buttons and
 * swiping move between the Gallery's pictures, and Escape, Close, or a click
 * outside the picture closes it, giving the keyboard's focus back to the
 * picture. Swiping leaves up and down, pinching, and a picture zoomed in on
 * to the browser, and the click a swipe can end in does nothing. A click with a key held, to open the picture's file elsewhere,
 * is left to the browser.
 */
export function lightboxScript(): string {
  return `(function(){if(window.__gfLightbox)return;window.__gfLightbox=1;var d=document,G=${q(LIGHTBOX_ATTRIBUTE)},I=${q(LIGHTBOX_ITEM_ATTRIBUTE)},D=${q(LIGHTBOX_DIALOG_ATTRIBUTE)},open=null,swiped=false;
function items(g){return Array.prototype.slice.call(g.querySelectorAll("["+I+"]"))}
function part(dl,n){return dl.querySelector("[data-gf-lightbox-"+n+"]")}
function show(o,i){var l=items(o.g);if(!l.length)return;o.i=(i+l.length)%l.length;var a=l[o.i],im=a.querySelector("img"),f=a.closest("figure"),c=f&&f.querySelector("figcaption"),pi=part(o.dl,"image"),pc=part(o.dl,"caption");pi.src=a.href;pi.alt=im?im.alt:"";pi.removeAttribute("aria-hidden");var nm=pi.alt||(c?c.textContent:"");if(nm)o.dl.setAttribute("aria-label",nm);if(pc){pc.textContent=c?c.textContent:"";pc.hidden=!c}var p=part(o.dl,"previous"),n=part(o.dl,"next");if(p)p.hidden=l.length<2;if(n)n.hidden=l.length<2}
function start(a){var g=a.closest("["+G+"]"),dl=g&&g.querySelector("dialog["+D+"]");if(!dl||!dl.showModal)return false;open={g:g,dl:dl,from:a,i:0};show(open,items(g).indexOf(a));zoom();if(!dl.open)dl.showModal();return true}
d.addEventListener("click",function(e){var t=e.target;if(swiped||!t||!t.closest)return;var a=t.closest("["+I+"]");if(a&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey&&e.button===0){if(start(a))e.preventDefault();return}
if(!open)return;if(t.closest("[data-gf-lightbox-close]")||t===open.dl)open.dl.close();else if(t.closest("[data-gf-lightbox-previous]"))show(open,open.i-1);else if(t.closest("[data-gf-lightbox-next]"))show(open,open.i+1)});
d.addEventListener("keydown",function(e){if(!open||!open.dl.open)return;if(e.key==="ArrowLeft")show(open,open.i-1);else if(e.key==="ArrowRight")show(open,open.i+1)});
d.addEventListener("close",function(e){if(open&&e.target===open.dl){var f=open.from;open=null;if(f&&f.focus)f.focus()}},true);
var x=null,y=0,v=window.visualViewport;function drop(){x=null}
// Zoomed in, a finger moves around the picture any way it likes.
function zoom(){if(open)open.dl.style.touchAction=v&&v.scale>1.01?"auto":""}
if(v)v.addEventListener("resize",zoom);
d.addEventListener("pointerdown",function(e){x=e.isPrimary!==false&&open&&open.dl.contains(e.target)&&!(v&&v.scale>1.01)?e.clientX:null;y=e.clientY});
d.addEventListener("pointercancel",drop);
d.addEventListener("pointerup",function(e){if(x===null||!open)return;var dx=e.clientX-x,dy=e.clientY-y;x=null;if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)){swiped=true;setTimeout(function(){swiped=false},50);show(open,open.i+(dx<0?1:-1))}})})();`;
}

/**
 * Videos that play on their own: for visitors who ask for less motion, they
 * wait to be played instead. HTML can't say that itself. `loadstart` comes
 * before a video plays, so ones Next.js's navigations add never start, and
 * the videos already on the page when this runs are stopped where they are.
 */
export function autoplayScript(): string {
  return `(function(){if(window.__gfAutoplay)return;window.__gfAutoplay=1;var A=${q(AUTOPLAY_ATTRIBUTE)},m=matchMedia("(prefers-reduced-motion: reduce)");
function hold(v){if(m.matches&&v&&v.autoplay&&v.hasAttribute(A)){v.autoplay=false;v.pause()}}
document.addEventListener("loadstart",function(e){hold(e.target)},true);
document.querySelectorAll("video["+A+"]").forEach(hold)})();`;
}

/**
 * The Announcement bar's close button: hides the bar and remembers it closed,
 * by its hash, which `announcementHideScript()` reads before the next page
 * shows.
 */
export function announcementScript(): string {
  return `(function(){if(window.__gfAnnouncement)return;window.__gfAnnouncement=1;var A=${q(ANNOUNCEMENT_ATTRIBUTE)},C=${q(ANNOUNCEMENT_CLOSE_ATTRIBUTE)},K=${q(ANNOUNCEMENT_STORAGE_KEY)};
document.addEventListener("click",function(e){var b=e.target&&e.target.closest?e.target.closest("["+C+"]"):null,bar=b&&b.closest("["+A+"]");if(!bar)return;var h=bar.getAttribute(A);bar.hidden=true;
try{var l=JSON.parse(localStorage.getItem(K)||"[]");if(!Array.isArray(l))l=[];l=l.filter(function(x){return x!==h});l.push(h);localStorage.setItem(K,JSON.stringify(l.slice(-${CLOSED_ANNOUNCEMENTS})))}catch(e){}})})();`;
}

/**
 * Hides the Announcement bars a visitor closed before they show: the bar
 * renders it just before itself, so it runs as the page is read, adding a
 * style for each closed bar to the page's `<head>`. Only hashes are read back,
 * so what a page's storage holds can't add anything else to it.
 */
export function announcementHideScript(): string {
  return `(function(){if(window.__gfAnnouncementHidden)return;window.__gfAnnouncementHidden=1;try{var l=JSON.parse(localStorage.getItem(${q(ANNOUNCEMENT_STORAGE_KEY)})||"[]");if(!Array.isArray(l))return;var r=l.filter(function(h){return typeof h==="string"&&/^[0-9a-f]{1,32}$/.test(h)}).map(function(h){return "["+${q(ANNOUNCEMENT_ATTRIBUTE)}+"='"+h+"']{display:none!important}"}).join("");if(!r)return;var s=document.createElement("style");s.textContent=r;document.head.appendChild(s)}catch(e){}})();`;
}

/**
 * The Form's questions that need at least one of several boxes ticked, which HTML has no way to ask for: while none
 * is, the first box is a required one, so the browser stops the form, moves to the question, and says why, as it does
 * for the form's other questions. It's worked out as the Send button is pressed (which Enter does too), before the
 * browser checks the form, and again as boxes change.
 */
export function oneOfScript(): string {
  return `(function(){if(window.__gfOneOf)return;window.__gfOneOf=1;var d=document,A=${q(ONE_OF_ATTRIBUTE)};
function check(g){var b=g.querySelectorAll("input[type=checkbox]"),f=b[0],n=!g.querySelector("input[type=checkbox]:checked");if(f){f.required=n;f.setCustomValidity(n?g.getAttribute(A)||"":"")}}
d.addEventListener("click",function(e){var b=e.target&&e.target.closest?e.target.closest("button,input"):null,f=b&&b.type==="submit"&&b.form;if(f)f.querySelectorAll("["+A+"]").forEach(check)},true);
d.addEventListener("change",function(e){var g=e.target&&e.target.closest?e.target.closest("["+A+"]"):null;if(g)check(g)})})();`;
}

/** Each built-in block's script, by the attribute that says a page needs it. */
export const BLOCK_SCRIPTS: readonly { attribute: string; script: () => string }[] = [
  { attribute: COPY_ATTRIBUTE, script: copyScript },
  { attribute: DARK_MODE_ATTRIBUTE, script: darkModeScript },
  { attribute: SEARCH_BOX_ATTRIBUTE, script: searchScript },
  { attribute: SUBMENU_BUTTON_ATTRIBUTE, script: menuScript },
  { attribute: LIGHTBOX_ATTRIBUTE, script: lightboxScript },
  { attribute: AUTOPLAY_ATTRIBUTE, script: autoplayScript },
  { attribute: ANNOUNCEMENT_CLOSE_ATTRIBUTE, script: announcementScript },
  { attribute: ONE_OF_ATTRIBUTE, script: oneOfScript },
];

/** The scripts a page's HTML needs: one for each kind of block it has that does something in the browser. */
export function blockScriptsFor(html: string): string[] {
  return BLOCK_SCRIPTS.filter(({ attribute }) => html.includes(` ${attribute}`)).map(({ script }) => script());
}
