import { hasLanguages, type MenuItem, type Menus, type SiteSettings, siteLanguages } from "@goodfellow-cms/core";
import { useRef, useState } from "react";
import { useKeptFocus } from "./kept-focus.js";
import { useStrings } from "./strings.js";
import { Button, Field, Tabs, TextField } from "./ui.js";

const MENU_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function move<T>(list: T[], index: number, by: -1 | 1): T[] {
  const target = index + by;
  if (target < 0 || target >= list.length) return list;
  const next = [...list];
  [next[index], next[target]] = [next[target] as T, next[index] as T];
  return next;
}

interface LinkRowProps {
  link: { label: string; href: string };
  index: number;
  count: number;
  /** Which row it is among all the menu's, such as `2.0`, for focus to follow it as it moves. */
  row: string;
  /** What screen readers call it, in its buttons' names. */
  name: string;
  onChange: (link: { label: string; href: string }) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}

function LinkRow({ link, index, count, row, name, onChange, onMove, onRemove }: LinkRowProps) {
  const t = useStrings();
  return (
    <div className="gfa-link-row" data-row={row}>
      <TextField label={t("menus.label")} value={link.label} onChange={(label) => onChange({ ...link, label })} />
      <TextField label={t("menus.href")} value={link.href} onChange={(href) => onChange({ ...link, href })} />
      <div className="gfa-link-row-actions">
        <Button
          variant="ghost"
          data-move="-1"
          aria-label={t("rows.moveUp", { name })}
          title={t("menus.moveUp")}
          disabled={index === 0}
          onClick={() => onMove(-1)}
        >
          ↑
        </Button>
        <Button
          variant="ghost"
          data-move="1"
          aria-label={t("rows.moveDown", { name })}
          title={t("menus.moveDown")}
          disabled={index === count - 1}
          onClick={() => onMove(1)}
        >
          ↓
        </Button>
        <Button variant="ghost" aria-label={t("rows.remove", { name })} onClick={onRemove}>
          {t("menus.remove")}
        </Button>
      </div>
    </div>
  );
}

/** Edits every menu: named lists of links, each link with optional links below it. */
export function MenusEditor({ menus, onChange }: { menus: Menus; onChange: (menus: Menus) => void }) {
  const t = useStrings();
  const names = Object.keys(menus).sort();
  const [selected, setSelected] = useState(names[0] ?? "");
  const [newName, setNewName] = useState("");
  const current = menus[selected] ? selected : (names[0] ?? "");
  const items = menus[current] ?? [];
  const newNameValid = MENU_NAME.test(newName) && !(newName in menus);

  const setItems = (next: MenuItem[]) => onChange({ ...menus, [current]: next });
  const root = useRef<HTMLDivElement>(null);
  const follow = useKeptFocus(root);
  /** Keeps focus on the button that moved a row, in its new place, or on the other one where that's as far as it goes. */
  const followRow = (row: string, by: -1 | 1) =>
    follow(`[data-row="${row}"] [data-move="${by}"]:not(:disabled)`, `[data-row="${row}"] [data-move]:not(:disabled)`);
  const nameOf = (link: { label: string; href: string }, index: number) =>
    link.label.trim() || link.href.trim() || t("rows.number", { number: String(index + 1) });
  const updateItem = (index: number, item: MenuItem) =>
    setItems(items.map((existing, i) => (i === index ? item : existing)));

  return (
    <div ref={root} className="gfa-menus">
      <p className="gfa-hint">{t("menus.intro")}</p>

      {names.length > 0 ? (
        <Tabs
          label={t("menus.tabs")}
          tabs={names.map((name) => ({ name, label: name }))}
          selected={current}
          onSelect={setSelected}
          panelClassName="gfa-menu"
        >
          {items.map((item, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: links have no ids, and content-based keys would change (and steal focus) on every keystroke
            <div key={index} className="gfa-menu-item">
              <LinkRow
                link={item}
                index={index}
                count={items.length}
                row={String(index)}
                name={nameOf(item, index)}
                onChange={(link) => updateItem(index, { ...item, ...link })}
                onMove={(by) => {
                  followRow(String(index + by), by);
                  setItems(move(items, index, by));
                }}
                onRemove={() => setItems(items.filter((_, i) => i !== index))}
              />
              <div className="gfa-menu-children">
                {(item.children ?? []).map((child, childIndex) => (
                  <LinkRow
                    // biome-ignore lint/suspicious/noArrayIndexKey: as above
                    key={childIndex}
                    link={child}
                    index={childIndex}
                    count={item.children?.length ?? 0}
                    row={`${index}.${childIndex}`}
                    name={nameOf(child, childIndex)}
                    onChange={(link) =>
                      updateItem(index, {
                        ...item,
                        children: item.children?.map((c, i) => (i === childIndex ? link : c)),
                      })
                    }
                    onMove={(by) => {
                      followRow(`${index}.${childIndex + by}`, by);
                      updateItem(index, { ...item, children: move(item.children ?? [], childIndex, by) });
                    }}
                    onRemove={() => {
                      const children = item.children?.filter((_, i) => i !== childIndex) ?? [];
                      const { children: _removed, ...rest } = item;
                      updateItem(index, children.length ? { ...item, children } : rest);
                    }}
                  />
                ))}
                <Button
                  variant="ghost"
                  aria-label={`${t("menus.addSublink")}: ${nameOf(item, index)}`}
                  onClick={() =>
                    updateItem(index, {
                      ...item,
                      children: [...(item.children ?? []), { label: t("menus.newLink"), href: "/" }],
                    })
                  }
                >
                  {t("menus.addSublink")}
                </Button>
              </div>
            </div>
          ))}
          <div className="gfa-menu-actions">
            <Button onClick={() => setItems([...items, { label: t("menus.newLink"), href: "/" }])}>
              {t("menus.addLink")}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                const { [current]: _removed, ...rest } = menus;
                onChange(rest);
              }}
            >
              {t("menus.deleteMenu")}
            </Button>
          </div>
        </Tabs>
      ) : (
        <p>{t("menus.empty")}</p>
      )}

      <div className="gfa-inline-form">
        <TextField
          label={t("menus.newName")}
          value={newName}
          onChange={setNewName}
          error={newName && !newNameValid ? t("menus.nameInvalid") : undefined}
        />
        <Button
          disabled={!newNameValid}
          onClick={() => {
            onChange({ ...menus, [newName]: [] });
            setSelected(newName);
            setNewName("");
          }}
        >
          {t("menus.add")}
        </Button>
      </div>
    </div>
  );
}

/**
 * The Menus tab: the main language's menus, and on a site in several
 * languages, each other language's, which start as a copy of the main
 * language's and are used in place of them on its pages. A language without
 * menus of its own shows the main language's.
 */
export function MenusTab({
  settings,
  menus,
  languageMenus,
  onMenusChange,
  onLanguageMenusChange,
}: {
  /** The settings as published, whose languages have pages already. */
  settings: SiteSettings;
  menus: Menus;
  languageMenus: Record<string, Menus>;
  onMenusChange: (menus: Menus) => void;
  onLanguageMenusChange: (languageMenus: Record<string, Menus>) => void;
}) {
  const t = useStrings();
  const languages = siteLanguages(settings);
  const [chosen, setChosen] = useState(languages[0]?.code ?? "");
  const language = languages.find((candidate) => candidate.code === chosen) ?? languages[0];
  if (!hasLanguages(settings) || !language) return <MenusEditor menus={menus} onChange={onMenusChange} />;
  const own = languageMenus[language.code];
  return (
    <div className="gfa-form">
      <Field label={t("menus.language")}>
        {(props) => (
          <select
            {...props}
            className="gfa-input"
            value={language.code}
            onChange={(event) => setChosen(event.target.value)}
          >
            {languages.map((candidate) => (
              <option key={candidate.code} value={candidate.code}>
                {candidate.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      {language.main ? (
        <MenusEditor key={language.code} menus={menus} onChange={onMenusChange} />
      ) : (
        <>
          <label className="gfa-checkbox">
            <input
              type="checkbox"
              checked={own !== undefined}
              onChange={(event) => {
                const { [language.code]: _dropped, ...others } = languageMenus;
                onLanguageMenusChange(event.target.checked ? { ...others, [language.code]: menus } : others);
              }}
            />
            {t("menus.ownMenus", { language: language.name })}
          </label>
          {own ? (
            <MenusEditor
              key={language.code}
              menus={own}
              onChange={(next) => onLanguageMenusChange({ ...languageMenus, [language.code]: next })}
            />
          ) : (
            <p className="gfa-hint">{t("menus.sameAsMain", { language: language.name })}</p>
          )}
        </>
      )}
    </div>
  );
}
