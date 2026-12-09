/**
 * Settings only owners may change (`metadata: { owners: true }`, such as
 * Custom HTML used exactly as written, and who a page is for), shown to
 * editors on full-stack sites as they are, without a way to change them.
 * Their server refuses such a change anyway (`ownersOnlyChanges()`,
 * `visibilityChanges()`); this only says so up front.
 */
import { isOwnersOnlyField } from "@goodfellow-cms/core";
import type { Config, CustomField, Field, Fields } from "@puckeditor/core";
import { useStrings } from "../strings.js";

function valueLabel(field: Field, value: unknown): string {
  const options = "options" in field && Array.isArray(field.options) ? field.options : [];
  const option = options.find((choice) => JSON.stringify(choice.value) === JSON.stringify(value));
  if (option) return String(option.label);
  return value === undefined || value === null ? "" : String(value);
}

function LockedField({ field, value }: { field: Field; value: unknown }) {
  const t = useStrings();
  return (
    <div className="gfa-locked-field">
      {field.label && <div className="gfa-locked-field-label">{field.label}</div>}
      <div className="gfa-locked-field-value">{valueLabel(field, value)}</div>
      <p className="gfa-locked-field-note">{t("owners.only")}</p>
    </div>
  );
}

/** A locked field carries the field it shows, so locking it again, as `resolveFields` given it may, keeps that. */
type Locked = CustomField<unknown> & { lockedField: Field };

function isLocked(field: Field): field is Field & Locked {
  return field.type === "custom" && "lockedField" in field;
}

function lockedField(field: Field): Field {
  if (isLocked(field)) return field;
  if (isOwnersOnlyField(field)) {
    const shown: Locked = {
      type: "custom",
      ...(field.label !== undefined && { label: field.label }),
      ...(field.metadata !== undefined && { metadata: field.metadata }),
      lockedField: field,
      render: ({ value }) => <LockedField field={field} value={value} />,
    };
    return shown as Field;
  }
  // A list's or a group's own settings can be owners' too.
  if (field.type === "array" && field.arrayFields && hasOwnersOnly(field.arrayFields)) {
    return { ...field, arrayFields: locked(field.arrayFields) };
  }
  if (field.type === "object" && field.objectFields && hasOwnersOnly(field.objectFields)) {
    return { ...field, objectFields: locked(field.objectFields) };
  }
  return field;
}

function hasOwnersOnly(fields: Fields): boolean {
  return Object.values(fields).some(
    (field) =>
      isOwnersOnlyField(field) ||
      (field.type === "array" && field.arrayFields !== undefined && hasOwnersOnly(field.arrayFields)) ||
      (field.type === "object" && field.objectFields !== undefined && hasOwnersOnly(field.objectFields)),
  );
}

function locked(fields: Fields): Fields {
  return Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, lockedField(field)])) as Fields;
}

/** The config with owners-only settings shown but not changeable, for editors who aren't owners. */
export function withOwnersOnlyLocked(config: Config): Config {
  const components = Object.fromEntries(
    Object.entries(config.components).map(([name, component]) => [name, withLocked(component)]),
  );
  const root = config.root && withLocked(config.root);
  return { ...config, components, ...(root && { root }) } as Config;
}

/** A block's, or the page's, settings locked, those its `resolveFields` gives as well. */
function withLocked<T extends { fields?: Fields; resolveFields?: unknown }>(component: T): T {
  const fields = component.fields ?? {};
  const resolve = component.resolveFields as ((...args: unknown[]) => Fields | Promise<Fields>) | undefined;
  if (!hasOwnersOnly(fields) && !resolve) return component;
  return {
    ...component,
    ...(hasOwnersOnly(fields) && { fields: locked(fields) }),
    ...(resolve && {
      resolveFields: async (...args: unknown[]) => locked(await resolve(...args)),
    }),
  };
}
