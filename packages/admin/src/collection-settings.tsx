import {
  addressPatternProblem,
  allPages,
  type Collection,
  type CollectionField,
  type CollectionFile,
  collectionFileSchema,
  collectionsLinkingTo,
  type Entry,
  entryLanguage,
  entryPathIn,
  entryTitle,
  FIELD_TYPES,
  type FieldType,
  GROUP_FIELD_TYPES,
  type GroupFieldType,
  isMembersCollection,
  isReservedPagePath,
  MAX_GROUP_FIELDS,
  type SiteSettings,
  serializeContent,
  TITLE_FIELD,
  VISIBILITY_PROP,
} from "@goodfellow-cms/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAdmin, useCollectionSource, useSiteContent } from "./admin-context.js";
import { collectionSettingsChanges, deleteCollectionChanges, slugify, uniqueName } from "./changes.js";
import { CollectionLayout } from "./collection-screen.js";
import { useKeptFocus } from "./kept-focus.js";
import { type Failure, PublishFailure } from "./publish-failure.js";
import { leave, useUnsavedChanges } from "./router.js";
import { type StringKey, useStrings } from "./strings.js";
import { Button, Dialog, ErrorMessage, Field, PublishedNotice, TextField } from "./ui.js";

/** A field being edited. New fields get their name when published, from their label. */
interface DraftField {
  key: string;
  name?: string;
  label: string;
  type: FieldType;
  required: boolean;
  hint: string;
  options: Array<{ value?: string; label: string }>;
  /** For a link to items, the collection it links to, and whether it holds several. */
  collection: string;
  multiple: boolean;
  /** For a repeating group, each row's fields. */
  subFields: DraftSubField[];
}

/** One of a repeating group's fields being edited, named from its label when published. */
interface DraftSubField {
  key: string;
  name?: string;
  label: string;
  type: GroupFieldType;
}

interface Draft {
  name: string;
  entryName: string;
  withPages: boolean;
  path: string;
  sortField: string;
  sortOrder: "asc" | "desc";
  /** The formatted-text field that is the body of entries' Markdown files, or "" for JSON files. */
  markdownBody: string;
  /**
   * Whether items are for the site's members only, which only a full-stack site offers: by the collection's own
   * setting or its template's, either of which keeps them out of what builds publish beside the pages.
   */
  membersOnly: boolean;
  /** For a calendar, the date and time field of its events, and the fields shown beside them, or "" for none. */
  calendarWhen: string;
  calendarPlace: string;
  calendarSummary: string;
  fields: DraftField[];
}

let nextKey = 0;
const newKey = () => `field-${nextKey++}`;

export function toDraft(settings: CollectionFile): Draft {
  return {
    name: settings.name,
    entryName: settings.entryName,
    withPages: settings.path !== undefined,
    path: settings.path ?? `/${slugify(settings.name) || "items"}/{slug}`,
    sortField: settings.sort?.field ?? TITLE_FIELD,
    sortOrder: settings.sort?.order ?? "asc",
    markdownBody: settings.markdown?.body ?? "",
    membersOnly: isMembersCollection({ settings }),
    calendarWhen: settings.calendar?.when ?? "",
    calendarPlace: settings.calendar?.place ?? "",
    calendarSummary: settings.calendar?.summary ?? "",
    fields: settings.fields.map((field) => ({
      key: newKey(),
      name: field.name,
      label: field.label,
      type: field.type,
      required: field.required ?? false,
      hint: field.hint ?? "",
      options: field.options ?? [],
      collection: field.collection ?? "",
      multiple: field.multiple ?? false,
      subFields: (field.fields ?? []).map((sub) => ({
        key: newKey(),
        name: sub.name,
        label: sub.label,
        type: sub.type,
      })),
    })),
  };
}

/** A name for a new field, made from its label: "Event date" → `event-date`. Names start with a letter. */
function fieldNameFor(label: string, taken: string[]): string {
  const slug = slugify(label);
  return uniqueName(/^[a-z]/.test(slug) ? slug : `field-${slug}`.replace(/-$/, ""), taken, "field");
}

/** Gives every new field and choice its name, so the draft can be checked and saved. */
function named(draft: Draft): DraftField[] {
  const taken = draft.fields.flatMap((field) => (field.name ? [field.name] : []));
  return draft.fields.map((field) => {
    const name = field.name ?? fieldNameFor(field.label, taken);
    if (!field.name) taken.push(name);
    const values = field.options.flatMap((option) => (option.value ? [option.value] : []));
    const options = field.options.map((option) => {
      if (option.value) return option;
      const value = uniqueName(slugify(option.label), values, "choice");
      values.push(value);
      return { ...option, value };
    });
    const subNames = field.subFields.flatMap((sub) => (sub.name ? [sub.name] : []));
    const subFields = field.subFields.map((sub) => {
      if (sub.name) return sub;
      const subName = fieldNameFor(sub.label, subNames);
      subNames.push(subName);
      return { ...sub, name: subName };
    });
    return { ...field, name, options, subFields };
  });
}

/** The settings the draft would save, before checking. */
export function fromDraft(settings: CollectionFile, draft: Draft): CollectionFile {
  const fields: CollectionField[] = named(draft).map((field) => ({
    name: field.name ?? "",
    label: field.label.trim(),
    type: field.type,
    ...(field.required && { required: true }),
    ...(field.hint.trim() && { hint: field.hint.trim() }),
    ...(hasChoices(field.type) && {
      options: field.options
        .filter((option) => option.label.trim())
        .map((option) => ({ value: option.value ?? "", label: option.label.trim() })),
    }),
    ...(field.type === "item" && { collection: field.collection, ...(field.multiple && { multiple: true }) }),
    ...(field.type === "group" && {
      fields: field.subFields.map((sub) => ({ name: sub.name ?? "", label: sub.label.trim(), type: sub.type })),
    }),
  }));
  const sortField = fields.some((field) => field.name === draft.sortField) ? draft.sortField : TITLE_FIELD;
  const isDefaultSort = sortField === TITLE_FIELD && draft.sortOrder === "asc";
  const {
    path: _path,
    sort: _sort,
    markdown: _markdown,
    calendar: _calendar,
    visibility: _visibility,
    ...rest
  } = settings;
  const body = fields.find((field) => field.name === draft.markdownBody && field.type === "richtext");
  // A calendar's fields that were removed, or whose type no longer fits, are left out.
  const fieldOf = (name: string, types: FieldType[]) =>
    fields.find((field) => field.name === name && types.includes(field.type))?.name;
  const when = fieldOf(draft.calendarWhen, CALENDAR_TYPES.when);
  const place = fieldOf(draft.calendarPlace, CALENDAR_TYPES.place);
  const summary = fieldOf(draft.calendarSummary, CALENDAR_TYPES.summary);
  return {
    ...rest,
    name: draft.name.trim(),
    entryName: draft.entryName.trim(),
    ...(draft.withPages && { path: draft.path.trim() }),
    fields,
    ...(!isDefaultSort && { sort: { field: sortField, order: draft.sortOrder } }),
    ...(body && { markdown: { body: body.name } }),
    ...(when && { calendar: { when, ...(place && { place }), ...(summary && { summary }) } }),
    // Items are kept out of the content API whether or not they have pages, so the setting stays with or without them.
    // Left checked, the collection keeps what it said, so one kept to members by its template alone isn't changed.
    ...(draft.membersOnly &&
      (isMembersCollection({ settings })
        ? settings.visibility && { visibility: settings.visibility }
        : { visibility: "members" as const })),
    // Unchecking it makes the items everyone's, so the template's own "Who can see this page" goes too.
    ...(!draft.membersOnly && rest.template && { template: everyonesTemplate(rest.template) }),
  };
}

/** A collection's template without its root's "Who can see this page" saying `members`. */
function everyonesTemplate(template: NonNullable<CollectionFile["template"]>): CollectionFile["template"] {
  const root = (template as { root?: { props?: Record<string, unknown> } }).root;
  if (root?.props?.[VISIBILITY_PROP] !== "members") return template;
  const { [VISIBILITY_PROP]: _visibility, ...props } = root.props;
  return { ...template, root: { ...root, props } } as CollectionFile["template"];
}

/** The kinds of field a calendar's settings can name. */
const CALENDAR_TYPES: Record<"when" | "place" | "summary", FieldType[]> = {
  when: ["event"],
  place: ["text", "textarea"],
  summary: ["text", "textarea", "richtext"],
};

const groupTypeLabels: Record<GroupFieldType, StringKey> = {
  text: "fields.type.text",
  textarea: "fields.type.textarea",
  number: "fields.type.number",
  date: "fields.type.date",
  link: "fields.type.link",
  image: "fields.type.image",
  yesno: "fields.type.yesno",
};

const typeLabels: Record<FieldType, StringKey> = {
  text: "fields.type.text",
  textarea: "fields.type.textarea",
  richtext: "fields.type.richtext",
  number: "fields.type.number",
  date: "fields.type.date",
  event: "fields.type.event",
  link: "fields.type.link",
  image: "fields.type.image",
  select: "fields.type.select",
  tags: "fields.type.tags",
  yesno: "fields.type.yesno",
  item: "fields.type.item",
  images: "fields.type.images",
  file: "fields.type.file",
  group: "fields.type.group",
};

/** Field types whose values are choices the collection's settings list. */
function hasChoices(type: FieldType): boolean {
  return type === "select" || type === "tags";
}

function move<T>(list: T[], index: number, by: -1 | 1): T[] {
  const target = index + by;
  if (target < 0 || target >= list.length) return list;
  const next = [...list];
  [next[index], next[target]] = [next[target] as T, next[index] as T];
  return next;
}

function FieldEditor({
  field,
  placeholder,
  collections,
  index,
  count,
  error,
  onChange,
  onMove,
  onRemove,
}: {
  field: DraftField;
  placeholder: string;
  /** The collections a link to items can link to. */
  collections: Array<{ id: string; name: string }>;
  index: number;
  count: number;
  error?: string;
  onChange: (field: DraftField) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const t = useStrings();
  const isTitle = field.name === TITLE_FIELD;
  const root = useRef<HTMLDivElement>(null);
  const follow = useKeptFocus(root);
  const name = field.label.trim() || t("rows.number", { number: String(index + 1) });
  /** Focus stays with the field as it moves, on the other button where that's as far as it goes. */
  const moveBy = (by: -1 | 1) => {
    follow(`[data-move="${by}"]:not(:disabled)`, "[data-move]:not(:disabled)");
    onMove(by);
  };
  return (
    <div ref={root} className="gfa-menu-item gfa-field-editor">
      <div className="gfa-field-editor-row">
        <TextField
          label={t("fields.label")}
          value={field.label}
          error={error}
          onChange={(label) => onChange({ ...field, label })}
        />
        <Field label={t("fields.type")}>
          {(props) => (
            <select
              {...props}
              className="gfa-input"
              value={field.type}
              disabled={Boolean(field.name)}
              onChange={(event) => {
                const type = event.target.value as FieldType;
                onChange({
                  ...field,
                  type,
                  ...(type === "item" && !field.collection && { collection: collections[0]?.id ?? "" }),
                  ...(type === "group" &&
                    field.subFields.length === 0 && {
                      subFields: [{ key: newKey(), label: t("fields.newLabel"), type: "text" as const }],
                    }),
                });
              }}
            >
              {FIELD_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(typeLabels[type])}
                </option>
              ))}
            </select>
          )}
        </Field>
        <div className="gfa-link-row-actions">
          <Button
            variant="ghost"
            data-move="-1"
            aria-label={t("rows.moveUp", { name })}
            title={t("menus.moveUp")}
            disabled={index === 0}
            onClick={() => moveBy(-1)}
          >
            ↑
          </Button>
          <Button
            variant="ghost"
            data-move="1"
            aria-label={t("rows.moveDown", { name })}
            title={t("menus.moveDown")}
            disabled={index === count - 1}
            onClick={() => moveBy(1)}
          >
            ↓
          </Button>
          {!isTitle && (
            <Button variant="ghost" aria-label={`${t("fields.remove")}: ${name}`} onClick={onRemove}>
              {t("fields.remove")}
            </Button>
          )}
        </div>
      </div>
      <TextField label={t("fields.hint")} value={field.hint} onChange={(hint) => onChange({ ...field, hint })} />
      {hasChoices(field.type) && (
        <fieldset className="gfa-choices">
          <legend className="gfa-label">{t("fields.options")}</legend>
          {field.options.map((option, optionIndex) => (
            <div key={option.value ?? `new-${optionIndex}`} className="gfa-inline-form">
              <TextField
                label={t("fields.option", { number: String(optionIndex + 1) })}
                value={option.label}
                onChange={(label) =>
                  onChange({
                    ...field,
                    options: field.options.map((existing, i) =>
                      i === optionIndex ? { ...existing, label } : existing,
                    ),
                  })
                }
              />
              <Button
                variant="ghost"
                aria-label={t("rows.remove", {
                  name: option.label.trim() || t("rows.number", { number: String(optionIndex + 1) }),
                })}
                onClick={() => onChange({ ...field, options: field.options.filter((_, i) => i !== optionIndex) })}
              >
                {t("menus.remove")}
              </Button>
            </div>
          ))}
          <Button onClick={() => onChange({ ...field, options: [...field.options, { label: "" }] })}>
            {t("fields.addOption")}
          </Button>
        </fieldset>
      )}
      {field.type === "item" && (
        <>
          <Field label={t("fields.linksTo")}>
            {(props) => (
              <select
                {...props}
                className="gfa-input"
                value={field.collection}
                disabled={Boolean(field.name)}
                onChange={(event) => onChange({ ...field, collection: event.target.value })}
              >
                {collections.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <label className="gfa-checkbox">
            <input
              type="checkbox"
              checked={field.multiple}
              onChange={(event) => onChange({ ...field, multiple: event.target.checked })}
            />
            {t("fields.multiple")}
          </label>
        </>
      )}
      {field.type === "group" && (
        <fieldset className="gfa-choices">
          <legend className="gfa-label">{t("fields.groupFields")}</legend>
          {field.subFields.map((sub, subIndex) => {
            const setSub = (changed: DraftSubField) =>
              onChange({ ...field, subFields: field.subFields.map((other, i) => (i === subIndex ? changed : other)) });
            return (
              <div key={sub.key} className="gfa-inline-form">
                <TextField
                  label={t("fields.label")}
                  value={sub.label}
                  onChange={(label) => setSub({ ...sub, label })}
                />
                <Field label={t("fields.type")}>
                  {(props) => (
                    <select
                      {...props}
                      className="gfa-input"
                      value={sub.type}
                      disabled={Boolean(sub.name)}
                      onChange={(event) => setSub({ ...sub, type: event.target.value as GroupFieldType })}
                    >
                      {GROUP_FIELD_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {t(groupTypeLabels[type])}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Button
                  variant="ghost"
                  aria-label={t("rows.remove", {
                    name: sub.label.trim() || t("rows.number", { number: String(subIndex + 1) }),
                  })}
                  disabled={field.subFields.length === 1}
                  onClick={() => onChange({ ...field, subFields: field.subFields.filter((_, i) => i !== subIndex) })}
                >
                  {t("menus.remove")}
                </Button>
              </div>
            );
          })}
          <Button
            disabled={field.subFields.length >= MAX_GROUP_FIELDS}
            onClick={() =>
              onChange({
                ...field,
                subFields: [...field.subFields, { key: newKey(), label: t("fields.newLabel"), type: "text" }],
              })
            }
          >
            {t("fields.addGroupField")}
          </Button>
        </fieldset>
      )}
      {!isTitle && (
        <label className="gfa-checkbox">
          <input
            type="checkbox"
            checked={field.required}
            onChange={(event) => onChange({ ...field, required: event.target.checked })}
          />
          {t("fields.required")}
        </label>
      )}
      <p className="gfa-hint">{t("fields.placeholder", { placeholder })}</p>
    </div>
  );
}

/** Whether entries are Markdown files, and which formatted-text field is their body. */
function MarkdownSetting({
  draft,
  names,
  onChange,
}: {
  draft: Draft;
  names: DraftField[];
  onChange: (body: string) => void;
}) {
  const t = useStrings();
  const bodies = names.filter((field) => field.type === "richtext" && field.name);
  const current = bodies.find((field) => field.name === draft.markdownBody);
  return (
    <>
      <label className="gfa-checkbox">
        <input
          type="checkbox"
          checked={current !== undefined}
          disabled={bodies.length === 0}
          onChange={(event) => onChange(event.target.checked ? (bodies[0]?.name ?? "") : "")}
        />
        {t("collectionSettings.markdown")}
      </label>
      <p className="gfa-hint">
        {t(bodies.length === 0 ? "collectionSettings.markdownNeedsText" : "collectionSettings.markdownHint")}
      </p>
      {current && bodies.length > 1 && (
        <Field label={t("collectionSettings.markdownBody")}>
          {(props) => (
            <select
              {...props}
              className="gfa-input"
              value={current.name}
              onChange={(event) => onChange(event.target.value)}
            >
              {bodies.map((field) => (
                <option key={field.key} value={field.name}>
                  {field.label || field.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
    </>
  );
}

/** Whether the collection is a calendar of events, and which fields say when and where they are. */
function CalendarSetting({
  draft,
  names,
  onChange,
}: {
  draft: Draft;
  names: DraftField[];
  onChange: (changes: Partial<Pick<Draft, "calendarWhen" | "calendarPlace" | "calendarSummary">>) => void;
}) {
  const t = useStrings();
  const ofTypes = (types: FieldType[]) => names.filter((field) => field.name && types.includes(field.type));
  const dates = ofTypes(CALENDAR_TYPES.when);
  const current = dates.find((field) => field.name === draft.calendarWhen);
  const select = (
    label: StringKey,
    value: string,
    choices: DraftField[],
    change: (name: string) => void,
    withNone: boolean,
  ) => (
    <Field label={t(label)}>
      {(props) => (
        <select {...props} className="gfa-input" value={value} onChange={(event) => change(event.target.value)}>
          {withNone && <option value="">{t("collectionSettings.calendarNone")}</option>}
          {choices.map((field) => (
            <option key={field.key} value={field.name}>
              {field.label || field.name}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
  return (
    <>
      <label className="gfa-checkbox">
        <input
          type="checkbox"
          checked={current !== undefined}
          disabled={dates.length === 0}
          onChange={(event) => onChange({ calendarWhen: event.target.checked ? (dates[0]?.name ?? "") : "" })}
        />
        {t("collectionSettings.calendar")}
      </label>
      <p className="gfa-hint">
        {t(dates.length === 0 ? "collectionSettings.calendarNeedsDate" : "collectionSettings.calendarHint")}
      </p>
      {current && (
        <div className="gfa-inline-form">
          {dates.length > 1 &&
            select(
              "collectionSettings.calendarWhen",
              current.name ?? "",
              dates,
              (calendarWhen) => onChange({ calendarWhen }),
              false,
            )}
          {select(
            "collectionSettings.calendarPlace",
            draft.calendarPlace,
            ofTypes(CALENDAR_TYPES.place),
            (calendarPlace) => onChange({ calendarPlace }),
            true,
          )}
          {select(
            "collectionSettings.calendarSummary",
            draft.calendarSummary,
            ofTypes(CALENDAR_TYPES.summary),
            (calendarSummary) => onChange({ calendarSummary }),
            true,
          )}
        </div>
      )}
    </>
  );
}

function DeleteCollectionDialog({ collection, onClose }: { collection: Collection; onClose: () => void }) {
  const t = useStrings();
  const { publish } = useAdmin();
  const { content } = useSiteContent();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>(null);
  const name = collection.settings.name;
  // Collections whose fields link to this one's items keep it, since their items name its items.
  const linking = collectionsLinkingTo(content, collection.id);

  const onDelete = async () => {
    setBusy(true);
    const result = await publish(deleteCollectionChanges(collection), t("collectionSettings.deleteMessage", { name }));
    setBusy(false);
    if (result.ok) {
      onClose();
      leave("#/collections");
    } else {
      setFailure(result);
    }
  };

  return (
    <Dialog title={t("collectionSettings.deleteTitle", { name })} onClose={onClose}>
      {linking.length > 0 ? (
        <p>
          {t("collectionSettings.deleteLinked", {
            name,
            collections: linking.map((other) => other.settings.name).join(", "),
          })}
        </p>
      ) : (
        <p>{t("collectionSettings.deleteBody", { name, count: String(collection.entries.length) })}</p>
      )}
      <PublishFailure failure={failure} />
      <div className="gfa-dialog-actions">
        <Button onClick={onClose}>{t("action.cancel")}</Button>
        <Button variant="danger" disabled={busy || linking.length > 0} onClick={() => void onDelete()}>
          {busy ? t("publish.publishing") : t("collectionSettings.delete")}
        </Button>
      </div>
    </Dialog>
  );
}

/** Finds an entry whose page would take an address something else already has, with a new address pattern. */
function addressClash(
  site: SiteSettings,
  entries: readonly Entry[],
  settings: CollectionFile,
  addresses: Set<string>,
): string | undefined {
  const used = new Set(addresses);
  for (const entry of entries) {
    const address = entryPathIn(site, settings, entry.slug, entryLanguage(site, entry));
    if (address === undefined) continue;
    if (used.has(address) || isReservedPagePath(address)) return entryTitle(entry);
    used.add(address);
  }
  return undefined;
}

/** Whether new settings give the collection's items other addresses, in any language. */
function movesPages(before: CollectionFile, after: CollectionFile): boolean {
  return before.path !== after.path || JSON.stringify(before.languagePaths) !== JSON.stringify(after.languagePaths);
}

/** A collection's name, page addresses, order, and fields. */
export function CollectionSettingsScreen({ collection }: { collection: Collection }) {
  const t = useStrings();
  const { blocks, publish, reload, account, state } = useAdmin();
  const { content } = useSiteContent();
  const source = useCollectionSource(collection.id);
  // The site as visitors see it, with a sourced collection's items, whose pages move when the address pattern changes.
  const visible = state.status === "ready" ? state.shown : undefined;
  const sourced = useMemo(
    () => (source ? (visible?.collections.find((one) => one.id === collection.id)?.entries ?? []) : []),
    [source, visible, collection.id],
  );
  // A source that couldn't be read leaves its items' addresses unknown, so a new pattern can't move their pages yet.
  const unread = Boolean(source) && state.status === "ready" && (state.unreadSources ?? []).includes(collection.id);
  // Without a server that reads the items, as on a static site, the admin panel never knows their pages.
  const elsewhere = Boolean(source) && !account?.sourcedItems;
  const [draft, setDraft] = useState(() => toDraft(collection.settings));
  const fieldList = useRef<HTMLDivElement>(null);
  useKeptFocus(fieldList);
  const [showErrors, setShowErrors] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [status, setStatus] = useState<
    | { type: "idle" | "publishing" | "done" | "invalid" }
    | { type: "failed"; reason: "conflict" | "error"; error: unknown }
  >({ type: "idle" });

  const next = useMemo(() => fromDraft(collection.settings, draft), [collection.settings, draft]);
  const errors = useMemo(() => {
    const result: Record<string, string> = {};
    const parsed = collectionFileSchema.safeParse(next);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) result[issue.path.join(".")] ??= issue.message;
    }
    if (!next.name) result.name = t("field.required");
    if (!next.entryName) result.entryName = t("field.required");
    next.fields.forEach((field, index) => {
      if (!field.label) result[`fields.${index}.label`] = t("field.required");
      if (hasChoices(field.type) && !field.options?.length)
        result[`fields.${index}.options`] = t("fields.optionsRequired");
      if (field.type === "item" && !content.collections.some((candidate) => candidate.id === field.collection))
        result[`fields.${index}.collection`] = t("fields.collectionRequired");
      if (field.type === "group" && field.fields?.some((sub) => !sub.label))
        result[`fields.${index}.fields`] = t("field.required");
    });
    if (next.path !== undefined) {
      if (addressPatternProblem(next.path)) result.path = t("address.invalid");
      else {
        // As visitors see the site, so other sourced collections' items keep their addresses too.
        const others = new Set(
          allPages(visible ?? content)
            .filter((page) => page.entry?.collection !== collection.id)
            .map((page) => page.path),
        );
        const clash = addressClash(content.settings, [...collection.entries, ...sourced], next, others);
        if (clash) result.path = t("collectionSettings.addressClash", { title: clash });
        else if (movesPages(collection.settings, next)) {
          // Moving pages it can't see would leave links to them pointing at the old addresses.
          if (elsewhere) result.path = t("collectionSettings.sourceElsewhere", { source: source ?? "" });
          else if (unread) result.path = t("collectionSettings.sourceUnread", { source: source ?? "" });
        }
      }
    }
    return result;
  }, [next, content, visible, collection, sourced, unread, elsewhere, source, t]);

  const valid = Object.keys(errors).length === 0;
  const dirty = serializeContent(next) !== serializeContent(collection.settings);
  // "Published." goes after a few seconds, or as soon as anything changes.
  const hidePublished = useCallback(
    () => setStatus((current) => (current.type === "done" ? { type: "idle" } : current)),
    [],
  );
  useEffect(() => {
    if (dirty) hidePublished();
  }, [dirty, hidePublished]);
  useUnsavedChanges(dirty);
  const shown = showErrors ? errors : {};
  const removed = collection.settings.fields.some(
    (field) => !draft.fields.some((candidate) => candidate.name === field.name),
  );
  const names = named(draft);

  const onPublish = async () => {
    setShowErrors(true);
    if (!valid) {
      setStatus({ type: "invalid" });
      return;
    }
    setStatus({ type: "publishing" });
    const settings = collectionFileSchema.parse(next);
    const result = await publish(
      collectionSettingsChanges(collection, settings, { content, blocks, ...(visible && { shown: visible }) }),
      t("collectionSettings.message", { name: next.name }),
    );
    if (result.ok) {
      // New fields and choices now have their names, which can't change any more.
      setDraft(toDraft(settings));
      setStatus({ type: "done" });
    } else if (result.reason === "checks") {
      setStatus({ type: "idle" });
    } else {
      setStatus({ type: "failed", reason: result.reason, error: result.error });
    }
  };

  const setField = (index: number, field: DraftField) =>
    setDraft({ ...draft, fields: draft.fields.map((existing, i) => (i === index ? field : existing)) });

  return (
    <CollectionLayout collection={collection} tab="settings">
      <div className="gfa-screen">
        <div className="gfa-screen-header">
          <h1>{t("collection.tab.settings")}</h1>
          <div className="gfa-header-actions">
            <Button
              variant="primary"
              disabled={status.type === "publishing" || !dirty}
              onClick={() => void onPublish()}
            >
              {status.type === "publishing" ? t("publish.publishing") : t("publish.button")}
            </Button>
            {status.type === "done" && <PublishedNotice onHide={hidePublished} />}
          </div>
        </div>
        {source && (
          <p className="gfa-hint">{t("collectionSettings.sourced", { name: collection.settings.name, source })}</p>
        )}
        {status.type === "invalid" && !valid && <ErrorMessage message={t("publish.invalid")} />}
        {status.type === "failed" && (
          <ErrorMessage
            message={t(status.reason === "conflict" ? "publish.conflict" : "publish.error")}
            error={status.error}
            action={
              status.reason === "conflict" ? (
                <Button onClick={() => void reload()}>{t("action.reload")}</Button>
              ) : undefined
            }
          />
        )}

        <div className="gfa-form">
          <h2 className="gfa-section-title">{t("collectionSettings.general")}</h2>
          <TextField
            label={t("newCollection.name")}
            hint={t("newCollection.nameHint")}
            value={draft.name}
            error={shown.name}
            onChange={(name) => setDraft({ ...draft, name })}
          />
          <TextField
            label={t("newCollection.entryName")}
            hint={t("newCollection.entryNameHint")}
            value={draft.entryName}
            error={shown.entryName}
            onChange={(entryName) => setDraft({ ...draft, entryName })}
          />
          <label className="gfa-checkbox">
            <input
              type="checkbox"
              checked={draft.withPages}
              onChange={(event) => setDraft({ ...draft, withPages: event.target.checked })}
            />
            {t("newCollection.pages")}
          </label>
          {draft.withPages && (
            <>
              <TextField
                label={t("collectionSettings.path")}
                hint={t("collectionSettings.pathHint")}
                value={draft.path}
                error={shown.path}
                onChange={(path) => setDraft({ ...draft, path })}
              />
              {collection.settings.path !== undefined && draft.path.trim() !== collection.settings.path && (
                <p className="gfa-hint">{t("collectionSettings.pathWarning")}</p>
              )}
            </>
          )}
          {/* Only a site with a server of its own can keep items to members; elsewhere a choice already published
              shows, so it can be undone, and stays while it's unchecked, so that can be undone too. It's apart from
              the pages' settings, since items without pages are still kept out of the content API. */}
          {(account?.members || isMembersCollection(collection)) && (
            <label className="gfa-checkbox">
              <input
                type="checkbox"
                checked={draft.membersOnly}
                onChange={(event) => setDraft({ ...draft, membersOnly: event.target.checked })}
              />
              {t("collectionSettings.membersOnly")}
            </label>
          )}
          <div className="gfa-inline-form">
            <Field label={t("collectionSettings.sortField")}>
              {(props) => (
                <select
                  {...props}
                  className="gfa-input"
                  value={draft.sortField}
                  onChange={(event) => setDraft({ ...draft, sortField: event.target.value })}
                >
                  {names.map((field) => (
                    <option key={field.key} value={field.name}>
                      {field.label || field.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label={t("collectionSettings.sortOrder")}>
              {(props) => (
                <select
                  {...props}
                  className="gfa-input"
                  value={draft.sortOrder}
                  onChange={(event) => setDraft({ ...draft, sortOrder: event.target.value as "asc" | "desc" })}
                >
                  <option value="asc">{t("collectionSettings.ascending")}</option>
                  <option value="desc">{t("collectionSettings.descending")}</option>
                </select>
              )}
            </Field>
          </div>

          <MarkdownSetting
            draft={draft}
            names={names}
            onChange={(markdownBody) => setDraft({ ...draft, markdownBody })}
          />
          {draft.markdownBody !== (collection.settings.markdown?.body ?? "") && collection.entries.length > 0 && (
            <p className="gfa-hint">{t("collectionSettings.markdownConverts")}</p>
          )}

          <CalendarSetting draft={draft} names={names} onChange={(changes) => setDraft({ ...draft, ...changes })} />

          <h2 className="gfa-section-title">{t("fields.title")}</h2>
          <p className="gfa-hint">{t("fields.intro")}</p>
          <div ref={fieldList} className="gfa-menu">
            {draft.fields.map((field, index) => (
              <FieldEditor
                key={field.key}
                field={field}
                placeholder={`{${names[index]?.name ?? ""}}`}
                index={index}
                count={draft.fields.length}
                collections={content.collections.map((candidate) => ({
                  id: candidate.id,
                  name:
                    candidate.id === collection.id ? draft.name || candidate.settings.name : candidate.settings.name,
                }))}
                error={
                  shown[`fields.${index}.label`] ??
                  shown[`fields.${index}.options`] ??
                  shown[`fields.${index}.collection`] ??
                  shown[`fields.${index}.fields`]
                }
                onChange={(changed) => setField(index, changed)}
                onMove={(by) => setDraft({ ...draft, fields: move(draft.fields, index, by) })}
                onRemove={() => setDraft({ ...draft, fields: draft.fields.filter((_, i) => i !== index) })}
              />
            ))}
          </div>
          {removed && <p className="gfa-hint">{t("fields.removed")}</p>}
          <div>
            <Button
              onClick={() =>
                setDraft({
                  ...draft,
                  fields: [
                    ...draft.fields,
                    {
                      key: newKey(),
                      label: t("fields.newLabel"),
                      type: "text",
                      required: false,
                      hint: "",
                      options: [],
                      collection: "",
                      multiple: false,
                      subFields: [],
                    },
                  ],
                })
              }
            >
              {t("fields.add")}
            </Button>
          </div>

          <h2 className="gfa-section-title">{t("collectionSettings.delete")}</h2>
          <div>
            <Button variant="danger" onClick={() => setDeleting(true)}>
              {t("collectionSettings.delete")}
            </Button>
          </div>
        </div>
        {deleting && <DeleteCollectionDialog collection={collection} onClose={() => setDeleting(false)} />}
      </div>
    </CollectionLayout>
  );
}
