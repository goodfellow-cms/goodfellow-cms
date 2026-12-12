import {
  allPages,
  type Collection,
  type Entry,
  entryAddress,
  entryLanguage,
  entryPathIn,
  entryTitle,
  isOnSite,
  itemsLinkingTo,
  mainLanguage,
  siteLanguages,
  trimChars,
} from "@goodfellow-cms/core";
import type { Data } from "@puckeditor/core";
import { type FormEvent, type ReactNode, useState } from "react";
import {
  stayingPaths,
  useAdmin,
  useCanChangeSettings,
  useCollectionSource,
  useMayBeItem,
  useSiteContent,
} from "./admin-context.js";
import {
  checkEntrySlug,
  collectionFileChange,
  type EntryNameProblem,
  entryFileChange,
  itemLinkRemovalChanges,
  moveEntryChanges,
  slugify,
  uniqueName,
} from "./changes.js";
import { type Failure, PublishFailure } from "./publish-failure.js";
import { PuckEditor } from "./puck-editor.js";
import { type CollectionTab, collectionHref, entryEditorHref, navigate } from "./router.js";
import { ScheduleStatus } from "./schedule.js";
import { type StringKey, useStrings } from "./strings.js";
import { EntryTranslations, unlinkEntryTranslations } from "./translations.js";
import { Button, Dialog, Field, TextField } from "./ui.js";
import { AppLink } from "./use-link.js";

const nameErrors: Record<EntryNameProblem, StringKey> = {
  invalid: "entryName.invalid",
  reserved: "entryName.reserved",
  taken: "entryName.taken",
};

/** A collection's item name for use mid-sentence: "Video" → "video", but "FAQ" stays "FAQ". */
export function inSentence(word: string): string {
  return word.length > 1 && word[1] === word[1]?.toLowerCase() ? word.charAt(0).toLowerCase() + word.slice(1) : word;
}

/** The tabs shared by a collection's screens, above the screen itself. */
export function CollectionLayout({
  collection,
  tab,
  children,
}: {
  collection: Collection;
  tab: CollectionTab;
  children: ReactNode;
}) {
  const t = useStrings();
  const owner = useCanChangeSettings();
  const tabs: Array<[CollectionTab, StringKey]> = [
    ["entries", "collection.tab.entries"],
    ...(owner && collection.settings.path
      ? [["template", "collection.tab.template"] as [CollectionTab, StringKey]]
      : []),
    ...(owner ? [["settings", "collection.tab.settings"] as [CollectionTab, StringKey]] : []),
  ];
  return (
    <div className="gfa-layout-screen">
      <nav className="gfa-tabs" aria-label={collection.settings.name}>
        <AppLink href="#/collections" className="gfa-tab">
          ← {t("collection.back")}
        </AppLink>
        <span className="gfa-tabs-title">{collection.settings.name}</span>
        {tabs.map(([name, label]) => (
          <AppLink
            key={name}
            href={collectionHref(collection.id, name)}
            className="gfa-tab"
            aria-current={name === tab ? "page" : undefined}
          >
            {t(label)}
          </AppLink>
        ))}
      </nav>
      <div className="gfa-layout-body">{children}</div>
    </div>
  );
}

function NewEntryDialog({ collection, onClose }: { collection: Collection; onClose: () => void }) {
  const t = useStrings();
  const { publish } = useAdmin();
  const { content, shown } = useSiteContent();
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>(null);
  const { settings } = collection;
  const entry = inSentence(settings.entryName);
  const languages = siteLanguages(content.settings);
  const [language, setLanguage] = useState(mainLanguage(content.settings));

  // Entries without pages get a file name from their title, since nobody sees it.
  const name = settings.path
    ? slug
    : uniqueName(
        slugify(title),
        collection.entries.map((existing) => existing.slug),
        slugify(settings.entryName),
      );
  const check = checkEntrySlug(
    name,
    collection,
    allPages(shown ?? content).map((page) => page.path),
    undefined,
    { settings: content.settings, code: language },
  );
  const mayBeItem = useMayBeItem();
  const item = check.ok ? mayBeItem(check.path) : undefined;
  const titleError = submitted && !title.trim() ? t("field.required") : undefined;
  const slugError = !submitted
    ? undefined
    : !check.ok
      ? t(nameErrors[check.problem])
      : item
        ? t("address.mayBeItem", { collection: item })
        : undefined;

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!title.trim() || !check.ok || item) return;
    setBusy(true);
    const result = await publish(
      [
        entryFileChange(
          collection,
          check.slug,
          { title: title.trim() },
          language === mainLanguage(content.settings) ? undefined : { inLanguage: language },
        ),
      ],
      t("newEntry.message", { entry, title: title.trim() }),
    );
    setBusy(false);
    if (result.ok) {
      onClose();
      navigate(entryEditorHref(collection.id, check.slug), () => true);
    } else {
      setFailure(result);
    }
  };

  return (
    <Dialog title={t("newEntry.title", { entry })} onClose={onClose}>
      <form onSubmit={onSubmit} className="gfa-form" noValidate>
        <TextField
          label={t("newEntry.entryTitle")}
          value={title}
          error={titleError}
          autoFocus
          onChange={(value) => {
            setTitle(value);
            if (!slugEdited) setSlug(slugify(value));
          }}
        />
        {languages.length > 1 && (
          <Field label={t("menus.language")} hint={t("newEntry.languageHint")}>
            {(props) => (
              <select
                {...props}
                className="gfa-input"
                value={language}
                onChange={(event) => setLanguage(event.target.value)}
              >
                {languages.map((candidate) => (
                  <option key={candidate.code} value={candidate.code}>
                    {candidate.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {settings.path && (
          <TextField
            label={t("newEntry.address")}
            hint={t("newEntry.addressHint", {
              example:
                entryPathIn(content.settings, settings, slug || "easter-vigil", language) ??
                entryAddress(settings.path, slug || "easter-vigil"),
            })}
            value={slug}
            error={slugError}
            onChange={(value) => {
              setSlug(value);
              setSlugEdited(true);
            }}
          />
        )}
        {!settings.path && slugError && <p className="gfa-error-text">{slugError}</p>}
        <PublishFailure failure={failure} />
        <div className="gfa-dialog-actions">
          <Button onClick={onClose}>{t("action.cancel")}</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? t("publish.publishing") : t("newEntry.title", { entry })}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function MoveEntryDialog({
  collection,
  entry,
  onClose,
}: {
  collection: Collection;
  entry: Entry;
  onClose: () => void;
}) {
  const t = useStrings();
  const { blocks, publish, unreadCollections } = useAdmin();
  const { content, shown } = useSiteContent();
  const [slug, setSlug] = useState(entry.slug);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>(null);
  const title = entryTitle(entry);
  const language = { settings: content.settings, code: entryLanguage(content.settings, entry) };
  const address = (candidate: string) =>
    entryPathIn(content.settings, collection.settings, candidate, language.code) ?? entryAddress("/{slug}", candidate);

  const check = checkEntrySlug(
    slug,
    collection,
    allPages(shown ?? content).map((page) => page.path),
    entry,
    language,
  );
  const mayBeItem = useMayBeItem();
  const item = check.ok && check.slug !== entry.slug ? mayBeItem(check.path) : undefined;
  const slugError = !submitted
    ? undefined
    : !check.ok
      ? t(nameErrors[check.problem])
      : item
        ? t("address.mayBeItem", { collection: item })
        : undefined;

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!check.ok || item) return;
    if (check.slug === entry.slug) return onClose();
    setBusy(true);
    const result = await publish(
      moveEntryChanges(
        content,
        collection,
        entry,
        check.slug,
        check.path,
        blocks,
        stayingPaths(content, shown, unreadCollections),
      ),
      t("moveEntry.message", {
        entry: inSentence(collection.settings.entryName),
        title,
        from: entry.path ?? entry.slug,
        to: check.path ?? check.slug,
      }),
    );
    setBusy(false);
    if (result.ok) onClose();
    else setFailure(result);
  };

  return (
    <Dialog title={t("movePage.title", { title })} onClose={onClose}>
      <form onSubmit={onSubmit} className="gfa-form" noValidate>
        <TextField
          label={t("movePage.address")}
          hint={t("newEntry.addressHint", { example: address(slug || entry.slug) })}
          value={slug}
          error={slugError}
          autoFocus
          onChange={setSlug}
        />
        <p className="gfa-hint">{t("movePage.links")}</p>
        <p className="gfa-hint">{t("movePage.warning")}</p>
        <PublishFailure failure={failure} />
        <div className="gfa-dialog-actions">
          <Button onClick={onClose}>{t("action.cancel")}</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? t("publish.publishing") : t("movePage.submit")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function DeleteEntryDialog({
  collection,
  entry,
  onClose,
}: {
  collection: Collection;
  entry: Entry;
  onClose: () => void;
}) {
  const t = useStrings();
  const { publish } = useAdmin();
  const { content } = useSiteContent();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>(null);
  const title = entryTitle(entry);
  const name = collection.settings.name;
  const linking = itemsLinkingTo(content, collection.id, entry.slug).filter((other) => other.file !== entry.file);

  const onDelete = async () => {
    setBusy(true);
    // Its translations stay, as items of their own.
    const unlinked = unlinkEntryTranslations(collection, entry);
    const result = await publish(
      [
        { path: entry.file, delete: true },
        ...unlinked,
        // Items that link to it stop linking to it.
        ...itemLinkRemovalChanges(content, collection, entry).filter(
          (change) => !unlinked.some((other) => other.path === change.path),
        ),
      ],
      t("deleteEntry.message", { entry: inSentence(collection.settings.entryName), title }),
    );
    setBusy(false);
    if (result.ok) onClose();
    else setFailure(result);
  };

  return (
    <Dialog title={t("deletePage.title", { title })} onClose={onClose}>
      <p>
        {entry.path
          ? t("deleteEntry.bodyPage", { title, name, path: entry.path })
          : t("deleteEntry.body", { title, name })}
      </p>
      {linking.length > 0 && (
        <>
          <p>{t("deleteEntry.linked")}</p>
          <ul>
            {linking.slice(0, 10).map((other) => (
              <li key={other.file}>{entryTitle(other)}</li>
            ))}
            {linking.length > 10 && <li>{t("deleteEntry.linkedMore", { count: String(linking.length - 10) })}</li>}
          </ul>
        </>
      )}
      <PublishFailure failure={failure} />
      <div className="gfa-dialog-actions">
        <Button onClick={onClose}>{t("action.cancel")}</Button>
        <Button variant="danger" disabled={busy} onClick={() => void onDelete()}>
          {busy ? t("publish.publishing") : t("pages.delete")}
        </Button>
      </div>
    </Dialog>
  );
}

type DialogState = { type: "new" } | { type: "move"; entry: Entry } | { type: "delete"; entry: Entry } | null;

/**
 * Whether an item has a page on the site now: an address, published, and
 * shown by its schedule, since the site leaves out what its schedule hides, a
 * source's items as much as files'.
 */
export function isViewable(item: Entry, now: Date, timeZone: string | undefined): boolean {
  return Boolean(item.path) && isOnSite(item.content, now, timeZone);
}

/** A link that opens an item's page on the site, in a new tab, unless it isn't there now (`isViewable()`). */
function ViewEntry({ item }: { item: Entry }) {
  const t = useStrings();
  const { siteUrl } = useAdmin();
  const { content } = useSiteContent();
  if (!isViewable(item, new Date(), content.settings.timeZone)) return null;
  return (
    <a
      className="gfa-button gfa-button-ghost"
      href={`${trimChars(siteUrl, "/", { start: false })}${item.path}`}
      target="_blank"
      rel="noreferrer"
    >
      {t("pages.view")}
    </a>
  );
}

/** A collection's items as a table: each one's title, its address where items have pages, and what can be done with it. */
function EntriesTable({
  collection,
  actionsLabel,
  empty,
  title,
  actions,
}: {
  collection: Collection;
  /** What shows when there are no items yet. */
  empty: string;
  /** What the column of actions is called, for screen readers. */
  actionsLabel: string;
  title: (item: Entry) => ReactNode;
  actions: (item: Entry) => ReactNode;
}) {
  const t = useStrings();
  const { settings } = collection;
  if (collection.entries.length === 0) return <p>{empty}</p>;
  return (
    <table className="gfa-table">
      <thead>
        <tr>
          <th>{t("entries.column.title")}</th>
          {settings.path && <th>{t("entries.column.address")}</th>}
          <th>
            <span className="gfa-visually-hidden">{actionsLabel}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {collection.entries.map((item) => (
          <tr key={item.slug}>
            <td>{title(item)}</td>
            {settings.path && (
              <td>
                <code>{item.path}</code>
              </td>
            )}
            <td className="gfa-row-actions">{actions(item)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A collection's items as the site shows them, read-only, where they come from another system. */
function SourcedEntries({ collection, source }: { collection: Collection; source: string }) {
  const t = useStrings();
  const { account, state, reload } = useAdmin();
  const { content } = useSiteContent();
  const { settings } = collection;
  // Its source couldn't be read as the site loaded: what's listed would be the folder's files, which the site doesn't
  // show. Other collections' sources may have been read.
  const unread = state.status === "ready" && (state.unreadSources ?? []).includes(collection.id);
  return (
    <CollectionLayout collection={collection} tab="entries">
      <div className="gfa-screen">
        <div className="gfa-screen-header">
          <h1>{settings.name}</h1>
        </div>
        <p className="gfa-hint">
          {t(account?.sourcedItems ? "entries.sourced" : "entries.sourcedElsewhere", { name: settings.name, source })}
        </p>
        {account?.sourcedItems && unread && (
          <div className="gfa-notice gfa-notice-warning" role="alert">
            <p>{t("entries.sourceUnread", { name: settings.name, source })}</p>
            <Button onClick={() => void reload()}>{t("action.tryAgain")}</Button>
          </div>
        )}
        {account?.sourcedItems && !unread && (
          <EntriesTable
            collection={collection}
            actionsLabel={t("pages.view")}
            empty={t("entries.empty", { name: settings.name })}
            title={(item) => (
              <>
                {entryTitle(item)}
                <ScheduleStatus schedule={item.content} content={content} />
              </>
            )}
            actions={(item) => <ViewEntry item={item} />}
          />
        )}
      </div>
    </CollectionLayout>
  );
}

/** A collection's items, with buttons to add, edit, rename, and delete them. */
export function EntriesScreen({ collection }: { collection: Collection }) {
  const source = useCollectionSource(collection.id);
  return source ? <SourcedEntries collection={collection} source={source} /> : <FileEntries collection={collection} />;
}

function FileEntries({ collection }: { collection: Collection }) {
  const { content } = useSiteContent();
  const t = useStrings();
  const [dialog, setDialog] = useState<DialogState>(null);
  const close = () => setDialog(null);
  const { settings } = collection;
  const entry = inSentence(settings.entryName);

  return (
    <CollectionLayout collection={collection} tab="entries">
      <div className="gfa-screen">
        <div className="gfa-screen-header">
          <h1>{settings.name}</h1>
          <Button variant="primary" onClick={() => setDialog({ type: "new" })}>
            {t("entries.add", { entry })}
          </Button>
        </div>

        <EntriesTable
          collection={collection}
          actionsLabel={t("pages.actions")}
          empty={t("entries.emptyAdd", { name: settings.name, entry })}
          title={(item) => (
            <>
              <a href={entryEditorHref(collection.id, item.slug)} className="gfa-link-strong">
                {entryTitle(item)}
              </a>
              <ScheduleStatus schedule={item.content} content={content} />
              <EntryTranslations
                collection={collection}
                entry={item}
                entryHref={(slug) => entryEditorHref(collection.id, slug)}
              />
            </>
          )}
          actions={(item) => (
            <>
              <a className="gfa-button gfa-button-secondary" href={entryEditorHref(collection.id, item.slug)}>
                {t("pages.edit")}
              </a>
              {item.path && (
                <>
                  <ViewEntry item={item} />
                  <Button variant="ghost" onClick={() => setDialog({ type: "move", entry: item })}>
                    {t("pages.move")}
                  </Button>
                </>
              )}
              <Button variant="ghost" onClick={() => setDialog({ type: "delete", entry: item })}>
                {t("pages.delete")}
              </Button>
            </>
          )}
        />

        {dialog?.type === "new" && <NewEntryDialog collection={collection} onClose={close} />}
        {dialog?.type === "move" && <MoveEntryDialog collection={collection} entry={dialog.entry} onClose={close} />}
        {dialog?.type === "delete" && (
          <DeleteEntryDialog collection={collection} entry={dialog.entry} onClose={close} />
        )}
      </div>
    </CollectionLayout>
  );
}

/** Lists the placeholders a template can use. */
function TemplateHelp({ collection }: { collection: Collection }) {
  const t = useStrings();
  return (
    <div className="gfa-template-help">
      <p>{t("template.help")}</p>
      <ul>
        {collection.settings.fields.map((field) => (
          <li key={field.name} className="gfa-template-help-item">
            <code>{`{${field.name}}`}</code> {field.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The design every entry's page shares, edited in Puck. */
export function TemplateScreen({ collection }: { collection: Collection }) {
  const t = useStrings();
  const { settings } = collection;

  if (!settings.path) {
    return (
      <CollectionLayout collection={collection} tab="template">
        <div className="gfa-screen">
          <p>{t("template.noPages", { name: settings.name })}</p>
        </div>
      </CollectionLayout>
    );
  }

  return (
    <CollectionLayout collection={collection} tab="template">
      <PuckEditor
        key={collection.id}
        kind="template"
        path={collection.entries[0]?.path ?? "/"}
        title={`${settings.name}: ${t("collection.tab.template")}`}
        data={settings.template as Data}
        collection={collection}
        notice={<TemplateHelp collection={collection} />}
        toChanges={(data) => ({
          changes: [collectionFileChange(collection.id, { ...settings, template: data as typeof settings.template })],
          message: t("template.message", { name: settings.name }),
        })}
      />
    </CollectionLayout>
  );
}
