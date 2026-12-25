import { Info, MoreHorizontal } from "lucide-react";
import {
  Fragment,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { LiveRegion, useStatus } from "./announce.js";
import { focusLost } from "./kept-focus.js";
import { focusScreenHeading } from "./screen-title.js";
import { useStrings } from "./strings.js";

export interface ActionMenuItem {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
  title?: string;
  dividerBefore?: boolean;
}

/**
 * An accessible overflow menu for secondary and destructive row actions.
 * Supports Escape, click-outside, and ArrowUp/ArrowDown/Home/End keyboard navigation, while focus is in the menu
 * or on its button, and closes once focus leaves both. Opened from the keyboard, focus goes to its first action;
 * the actions are one stop for Tab, which leaves the menu.
 */
export function ActionMenu({ label, items }: { label: string; items: ActionMenuItem[] }) {
  const [open, setOpen] = useState(false);
  const entering = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open || !entering.current) return;
    entering.current = false;
    list.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!list.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      // Keys typed anywhere else on the page are someone else's.
      if (!root.current?.contains(document.activeElement)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus();
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      const buttons = [
        ...(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []),
      ];
      if (buttons.length === 0) return;
      event.preventDefault();
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? buttons.length - 1
            : event.key === "ArrowDown"
              ? (current + 1) % buttons.length
              : current === -1
                ? buttons.length - 1
                : (current - 1 + buttons.length) % buttons.length;
      buttons[next]?.focus();
    };
    // Tabbing or clicking away closes it, so it never stays open behind what has focus.
    const onFocusOut = (event: FocusEvent) => {
      if (!root.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
    };
    const container = root.current;
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    container?.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
      container?.removeEventListener("focusout", onFocusOut);
    };
  }, [open]);

  if (items.length === 0) return null;

  return (
    <div ref={root} className="gfa-action-menu">
      <button
        ref={trigger}
        type="button"
        className="gfa-button gfa-button-ghost gfa-action-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        title={label}
        onClick={(event) => {
          // Safari doesn't focus a button that's clicked, and Escape only closes a menu that has the focus.
          if (!open) trigger.current?.focus();
          // Enter and Space click without a pointer, which counts no presses.
          entering.current = !open && event.detail === 0;
          setOpen((was) => !was);
        }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" || open) return;
          event.preventDefault();
          entering.current = true;
          setOpen(true);
        }}
      >
        <MoreHorizontal size={16} aria-hidden="true" />
      </button>
      {open && (
        <div ref={list} id={menuId} role="menu" tabIndex={-1} className="gfa-action-menu-list">
          {items.map((item) => (
            <Fragment key={item.label}>
              {item.dividerBefore && <hr className="gfa-action-menu-sep" />}
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                className={`gfa-action-menu-item${item.danger ? " gfa-action-menu-item-danger" : ""}`}
                disabled={item.disabled}
                title={item.title}
                onClick={() => {
                  // The item goes as the menu closes, so focus goes back to the button first: a dialog the action
                  // opens returns focus to whatever had it, which would otherwise be the page itself.
                  trigger.current?.focus();
                  setOpen(false);
                  item.onSelect();
                }}
              >
                {item.label}
              </button>
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

export function Button({
  variant = "secondary",
  type = "button",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost" }) {
  return <button type={type} {...props} className={`gfa-button gfa-button-${variant} ${props.className ?? ""}`} />;
}

interface FieldProps {
  label: string;
  hint?: string;
  error?: string;
  children: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => ReactNode;
}

/** A labelled form control with an optional hint and error message. */
export function Field({ label, hint, error, children }: FieldProps) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="gfa-field">
      <label htmlFor={id} className="gfa-label">
        {label}
      </label>
      {children({ id, "aria-describedby": describedBy, "aria-invalid": error ? true : undefined })}
      {hint && (
        <p id={`${id}-hint`} className="gfa-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="gfa-error-text">
          {error}
        </p>
      )}
    </div>
  );
}

export function TextField({
  label,
  hint,
  error,
  value,
  onChange,
  ...input
}: Omit<FieldProps, "children"> &
  Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & {
    value: string;
    onChange: (value: string) => void;
  }) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(props) => (
        <input
          {...input}
          {...props}
          className="gfa-input"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

/** Shows what went wrong in plain words, with the technical details behind a toggle. */
export function ErrorMessage({ message, error, action }: { message: string; error?: unknown; action?: ReactNode }) {
  const t = useStrings();
  const details = error instanceof Error ? `${error.name}: ${error.message}` : error ? String(error) : "";
  return (
    <div className="gfa-notice gfa-notice-error" role="alert">
      <p>{message}</p>
      {details && (
        <details className="gfa-details">
          <summary>{t("details.show")}</summary>
          <pre>{details}</pre>
        </details>
      )}
      {action}
    </div>
  );
}

/** Fields whose typed words are work to lose: not a search, a choice, or a file. */
const TYPED = "textarea, input:is(:not([type]), [type=text], [type=url], [type=email], [type=password], [type=tel])";

/**
 * A modal dialog using the native `<dialog>` element. However it goes, by Escape, one of its buttons, or because
 * what it did is published, focus goes back to what opened it, or to the screen's heading where that's gone too.
 *
 * Escape asks first where something was typed in it, or where `changed` says there's something to lose. Its own
 * buttons say what they do, so they don't ask.
 */
export function Dialog({
  title,
  onClose,
  changed = false,
  children,
}: {
  title: string;
  onClose: () => void;
  changed?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const typed = useRef(false);
  const [asking, setAsking] = useState(false);
  // Its own id, since a dialog can open over another, such as the site checks' over a delete dialog.
  const titleId = useId();
  // Opened at layout time, before the effects of what's in it, so a status message drawn with the dialog is shown, and
  // said, at once.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => {
      // Browsers give focus back only as a dialog closes, not as an open one is taken off the page.
      if (dialog.open) dialog.close();
      // What opened it can go as it does, such as a deleted page's row, once this is done.
      setTimeout(() => {
        if (focusLost()) focusScreenHeading();
      }, 0);
    };
  }, []);
  // A file field's own `cancel` and a dialog drawn inside this one reach here too, and aren't this one's.
  const own = (event: { target: EventTarget; currentTarget: EventTarget }) => event.target === event.currentTarget;
  return (
    <dialog
      ref={ref}
      className="gfa-dialog"
      onClose={(event) => {
        // One that's gone needs no closing, and onClose could close what took its place. One that's open again was
        // closed only for a moment, as React's Strict Mode does while developing.
        if (own(event) && ref.current && !ref.current.open) onClose();
      }}
      onCancel={(event) => {
        // Pressed twice in a row, Escape closes it whatever this says, as browsers make sure of.
        if (!own(event) || !(changed || typed.current)) return;
        event.preventDefault();
        setAsking(true);
      }}
      onInput={(event) => {
        if ((event.target as Element).matches(TYPED)) typed.current = true;
      }}
      aria-labelledby={titleId}
    >
      <h2 id={titleId} className="gfa-dialog-title">
        {title}
      </h2>
      {children}
      {asking && <KeepChanges onKeep={() => setAsking(false)} onDiscard={() => ref.current?.close()} />}
      {/* Its own live region, since the open dialog makes the rest of the page inert, the admin panel's too. */}
      <LiveRegion />
    </dialog>
  );
}

/** What Escape in a dialog with changes in it shows, with focus on the button that loses nothing. */
function KeepChanges({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  const t = useStrings();
  const id = useId();
  const keep = useRef<HTMLButtonElement>(null);
  const before = useRef<Element | null>(null);
  useEffect(() => {
    // Once: React's Strict Mode runs this again while developing, with focus on the button by then.
    before.current ??= document.activeElement;
    keep.current?.focus();
    keep.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  return (
    <div className="gfa-notice gfa-notice-warning gfa-dialog-asking">
      <p id={id}>{t("dialog.changes")}</p>
      <div className="gfa-dialog-actions">
        <button
          ref={keep}
          type="button"
          className="gfa-button gfa-button-secondary"
          aria-describedby={id}
          onClick={() => {
            onKeep();
            if (before.current instanceof HTMLElement) before.current.focus();
          }}
        >
          {t("dialog.keep")}
        </button>
        <Button variant="danger" onClick={onDiscard}>
          {t("dialog.discard")}
        </Button>
      </div>
    </div>
  );
}

export interface Tab<Name extends string> {
  name: Name;
  label: string;
  disabled?: boolean;
}

/**
 * Tabs and the panel of the one that's selected: one stop for Tab, with the arrow keys, Home, and End moving
 * between them and selecting as they go.
 */
export function Tabs<Name extends string>({
  label,
  tabs,
  selected,
  onSelect,
  className = "gfa-tabs",
  panelClassName,
  children,
}: {
  /** What the tabs are, for screen readers. */
  label: string;
  tabs: readonly Tab<Name>[];
  selected: Name;
  onSelect: (name: Name) => void;
  className?: string;
  panelClassName?: string;
  children: ReactNode;
}) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const tabId = (name: string) => `${id}-tab-${name}`;
  const onKeyDown = (event: ReactKeyboardEvent) => {
    const names = tabs.filter((tab) => !tab.disabled).map((tab) => tab.name);
    const at = names.indexOf(selected);
    const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: names.length - 1 }[event.key];
    if (next === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const name = names[(next + names.length) % names.length];
    if (name === undefined) return;
    if (name !== selected) onSelect(name);
    list.current?.querySelector<HTMLElement>(`#${CSS.escape(tabId(name))}`)?.focus();
  };
  return (
    <>
      <div ref={list} className={className} role="tablist" aria-label={label} onKeyDown={onKeyDown}>
        {tabs.map((tab) => (
          <button
            key={tab.name}
            id={tabId(tab.name)}
            type="button"
            role="tab"
            aria-selected={tab.name === selected}
            tabIndex={tab.name === selected ? 0 : -1}
            disabled={tab.disabled}
            className="gfa-tab"
            onClick={() => onSelect(tab.name)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" aria-labelledby={tabId(selected)} className={panelClassName}>
        {children}
      </div>
    </>
  );
}

/** How long "Published." shows under the Publish button. */
export const PUBLISHED_NOTICE_MS = 5000;

/**
 * "Published.", just under the Publish button, which goes after a few seconds.
 * Put it in the `gfa-header-actions` the button is in; screens hide it sooner
 * when anything changes. `onHide` must keep its identity, or the time restarts.
 * It's placed on the screen, under its parent's right-hand edge, since editors'
 * headers clip what hangs below them.
 */
export function PublishedNotice({ onHide }: { onHide: () => void }) {
  const t = useStrings();
  const ref = useRef<HTMLParagraphElement>(null);
  const [place, setPlace] = useState<{ top: number; right: number }>();
  const status = useStatus(ref);
  useLayoutEffect(() => {
    const anchor = ref.current?.parentElement?.getBoundingClientRect();
    if (anchor) setPlace({ top: anchor.bottom + 8, right: document.documentElement.clientWidth - anchor.right });
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(onHide, PUBLISHED_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [onHide]);
  return (
    // Transparent, not hidden, until it's placed, for screen readers that read it by its role (see `useStatus()`).
    <p ref={ref} className="gfa-published" style={place ?? { opacity: 0 }} {...status}>
      {t("publish.done")}
    </p>
  );
}

/** `value`, once it's stayed the same for `ms`: for work too slow to do on every keystroke, such as previews. */
export function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** Where Goodfellow's documentation is, which the admin panel links to for more than a hint can say. */
export const DOCS_URL = "https://goodfellowcms.com/docs/";

/** A page of the documentation, or a section of one, by its address and heading's link name. */
export function docsLink(page: string, section?: string): string {
  return `${DOCS_URL}${page}/${section ? `#${section}` : ""}`;
}

/**
 * A small "i" beside a control: pointing at it or focusing it shows `text`,
 * and choosing it opens `href`, a page of the documentation, in a new tab.
 */
export function InfoBubble({ label, text, href }: { label: string; text: string; href: string }) {
  const t = useStrings();
  const id = useId();
  // Escape hides the words, as WCAG 1.4.13 asks, until the pointer and focus have both left and come back.
  const [dismissed, setDismissed] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const bubble = ref.current;
    if (!bubble) return;
    let hovered = false;
    const focused = () => bubble.contains(document.activeElement);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || (!hovered && !focused()) || bubble.hasAttribute("data-dismissed")) return;
      setDismissed(true);
      // Only the words close: a dialog around the bubble stays open.
      event.preventDefault();
      event.stopPropagation();
    };
    const onEnter = () => {
      hovered = true;
    };
    const onLeave = () => {
      hovered = false;
      if (!focused()) setDismissed(false);
    };
    const onFocusOut = (event: FocusEvent) => {
      if (!hovered && !bubble.contains(event.relatedTarget as Node | null)) setDismissed(false);
    };
    // Captured, so Escape reaches the bubble before a dialog it's in.
    document.addEventListener("keydown", onKeyDown, true);
    bubble.addEventListener("mouseenter", onEnter);
    bubble.addEventListener("mouseleave", onLeave);
    bubble.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      bubble.removeEventListener("mouseenter", onEnter);
      bubble.removeEventListener("mouseleave", onLeave);
      bubble.removeEventListener("focusout", onFocusOut);
    };
  }, []);
  return (
    <span ref={ref} className="gfa-info" data-dismissed={dismissed || undefined}>
      <a className="gfa-info-button" href={href} target="_blank" rel="noopener noreferrer" aria-describedby={id}>
        <Info size={16} aria-hidden="true" />
        <span className="gfa-visually-hidden">
          {label} {t("app.opensNewTab")}
        </span>
      </a>
      <span id={id} role="tooltip" className="gfa-info-text">
        {text}
      </span>
    </span>
  );
}
