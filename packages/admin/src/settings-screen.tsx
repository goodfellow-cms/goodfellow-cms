import {
  CODE_PURPOSES,
  CODE_THEMES,
  type CodePurpose,
  type ConsentSettings,
  contrastProblems,
  customCssBuildRules,
  customFontFileChanges,
  DEFAULT_CODE_THEMES,
  DEFAULT_DARK_THEME_COLORS,
  DEFAULT_THEME_COLORS,
  endsHeldTemplate,
  type FileChange,
  type FormSettings,
  formTarget,
  HeadCodeError,
  type Menus,
  mainLanguage,
  menusFileSchema,
  parseHeadCode,
  type Redirect,
  redirectProblems,
  SEARCH_ENGINES,
  type SearchEngine,
  type SiteCode,
  type SiteContent,
  type SiteProblem,
  type SiteSettings,
  searchEngine,
  serializeContent,
  siteSettingsSchema,
  skipLinkDefault,
  storedRedirects,
  THEME_COLORS,
  type ThemeColor,
} from "@goodfellow-cms/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAdmin, useSiteContent } from "./admin-context.js";
import { StatusMessage } from "./announce.js";
import {
  codeFileChanges,
  customCssFileChange,
  menusFileChange,
  redirectsFileChange,
  siteSettingsFileChange,
  storedCss,
} from "./changes.js";
import { listOf } from "./checks-dialog.js";
import { CodeEditor } from "./code-editor.js";
import { ConsentSection, cleanConsent } from "./consent-settings.js";
import { FontPicker } from "./font-picker.js";
import { FreeServices } from "./free-services.js";
import { useHistory } from "./history.js";
import { cleanLanguages, LanguagesTab, languagesProblem } from "./languages-tab.js";
import { MediaField } from "./media-library.js";
import { MenusTab } from "./menus-editor.js";
import { type AddedFontFiles, OwnFonts, useOwnFontsShown } from "./own-fonts.js";
import { PartsEditor } from "./parts-editor.js";
import { InlinePreviewFrame, PreviewFrame, type PreviewScheme, PreviewSchemeSwitch } from "./preview.js";
import { usePublishErrorMessage } from "./publish-failure.js";
import { filledRedirects, RedirectsEditor } from "./redirects-editor.js";
import { type SettingsSection, sectionId, useUnsavedChanges } from "./router.js";
import { useSignInExposed } from "./security-screen.js";
import { describeContrast } from "./site-checks.js";
import { type StringKey, type Translate, useStrings } from "./strings.js";
import { usePreviewScheme } from "./theme.js";
import { Button, ErrorMessage, Field, PublishedNotice, TextField, useDebounced } from "./ui.js";
import { useSitePages } from "./use-site-pages.js";

export type SettingsTab = "general" | "languages" | "theme" | "menus" | "redirects" | "css" | "code";
export const SETTINGS_TABS: SettingsTab[] = ["general", "languages", "theme", "menus", "redirects", "css", "code"];

const tabLabels: Record<SettingsTab, StringKey> = {
  general: "settings.tab.general",
  languages: "settings.tab.languages",
  theme: "settings.tab.theme",
  menus: "settings.tab.menus",
  redirects: "settings.tab.redirects",
  css: "settings.tab.css",
  code: "settings.tab.code",
};

const EMPTY_CODE: SiteCode = { head: "", body: "" };

/**
 * Why the head's code can't be published, in plain words, or `undefined` if it
 * can. `held`, for a site that asks visitors first, also refuses code that would
 * end the template it's held in.
 */
function headCodeProblem(t: ReturnType<typeof useStrings>, head: string, held: boolean): string | undefined {
  try {
    parseHeadCode(head);
    return held && endsHeldTemplate(head) ? t("code.error.template") : undefined;
  } catch (error) {
    if (!(error instanceof HeadCodeError)) throw error;
    const { problem } = error;
    if (problem.code === "text") return t("code.error.text", { text: problem.text });
    if (problem.code === "tag") return t("code.error.tag", { tag: problem.tag });
    return t("code.error.unclosed", { tag: problem.tag === "!--" ? "<!--" : `<${problem.tag}>` });
  }
}

/** The colors the form has values for, leaving out the ones left at their defaults. */
function filledColors(colors: Partial<Record<ThemeColor, string>> | undefined): Partial<Record<ThemeColor, string>> {
  return Object.fromEntries(Object.entries(colors ?? {}).filter(([, value]) => value?.trim()));
}

/** Turns the form's values into settings: empty optional fields are left out rather than saved as "". */
function cleanSettings(draft: SiteSettings): unknown {
  const optional = (value: string | undefined) => (value?.trim() ? value.trim() : undefined);
  const colors = filledColors(draft.theme.colors);
  const darkColors = filledColors(draft.theme.darkColors);
  const darkLogo = optional(draft.logo?.darkSrc);
  return {
    ...draft,
    ...cleanLanguages(draft),
    url: optional(draft.url),
    externalLinksInNewTab: draft.externalLinksInNewTab || undefined,
    noAiTraining: draft.noAiTraining || undefined,
    // Pagefind, the default, isn't written down.
    search: draft.search && draft.search.engine !== "pagefind" ? draft.search : undefined,
    timeZone: optional(draft.timeZone),
    skipLink: optional(draft.skipLink),
    favicon: optional(draft.favicon),
    socialImage: optional(draft.socialImage),
    logo: draft.logo?.src.trim()
      ? { src: draft.logo.src.trim(), alt: draft.logo.alt, ...(darkLogo && { darkSrc: darkLogo }) }
      : undefined,
    contact: cleanContact(draft.contact),
    sameAs: draft.sameAs?.map((link) => link.trim()).filter(Boolean).length
      ? draft.sameAs.map((link) => link.trim()).filter(Boolean)
      : undefined,
    forms: cleanForms(draft.forms),
    consent: cleanConsent(draft.consent, draft.language),
    theme: {
      colors,
      fonts: cleanFonts(draft.theme.fonts),
      radius: optional(draft.theme.radius),
      // Dark colors are kept while dark mode is off, so turning it back on finds them again.
      darkMode: draft.theme.darkMode || undefined,
      darkColors: Object.keys(darkColors).length > 0 ? darkColors : undefined,
      code: cleanCode(draft.theme.code),
      parts: cleanParts(draft.theme.parts),
    },
  };
}

/** Parts' classes without the ones left empty. */
function cleanParts(parts: SiteSettings["theme"]["parts"]): SiteSettings["theme"]["parts"] {
  const kept = Object.entries(parts ?? {}).flatMap(([name, classes]) =>
    classes.trim() ? [[name, classes.trim()]] : [],
  );
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

/** A font's kind is kept only with the font, which is all it's about. */
function cleanFonts(fonts: SiteSettings["theme"]["fonts"]): SiteSettings["theme"]["fonts"] {
  const heading = fonts.heading?.trim() || undefined;
  const body = fonts.body?.trim() || undefined;
  return {
    heading,
    ...(heading && fonts.headingCategory && { headingCategory: fonts.headingCategory }),
    body,
    ...(body && fonts.bodyCategory && { bodyCategory: fonts.bodyCategory }),
    ...(fonts.custom?.length && { custom: fonts.custom }),
  };
}

function cleanCode(code: SiteSettings["theme"]["code"]): SiteSettings["theme"]["code"] {
  const cleaned = {
    ...(code?.light && { light: code.light }),
    ...(code?.dark && { dark: code.dark }),
    ...(code?.background === "site" && { background: "site" as const }),
  };
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

function cleanContact(contact: SiteSettings["contact"]): SiteSettings["contact"] {
  const entries = Object.entries(contact ?? {}).flatMap(([key, value]) => (value?.trim() ? [[key, value.trim()]] : []));
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

/** Form settings without empty values, or `undefined` when they're all the defaults. */
function cleanForms(forms: FormSettings | undefined): FormSettings | undefined {
  if (!forms) return undefined;
  const accessKey = forms.accessKey?.trim();
  const address = forms.address?.trim();
  const cleaned: FormSettings = {
    service: forms.service,
    ...(accessKey && { accessKey }),
    ...(address && { address }),
    ...(forms.captcha && { captcha: true }),
  };
  return Object.keys(cleaned).length === 1 && cleaned.service === "web3forms" ? undefined : cleaned;
}

/** Why forms couldn't send answers with these settings, when what's written can't be used. Empty ones are fine. */
function formsProblem(t: ReturnType<typeof useStrings>, forms: FormSettings | undefined): string | undefined {
  const target = formTarget(forms);
  if (!("problem" in target)) return undefined;
  if (target.problem === "bad-key") return t("forms.error.key");
  if (target.problem === "bad-address")
    return t(forms?.service === "formspree" ? "forms.error.formspree" : "forms.error.address");
  return undefined;
}

const FORM_SERVICES: Array<FormSettings["service"]> = ["web3forms", "formspree", "other"];

/** What searches the site: each of `SEARCH_ENGINES`, with what it's good for. */
function SearchSettings({ engine, onChange }: { engine: SearchEngine; onChange: (engine: SearchEngine) => void }) {
  const t = useStrings();
  return (
    <>
      <h2 className="gfa-section-title">{t("general.search")}</h2>
      <p className="gfa-hint">{t("general.searchHint")}</p>
      <fieldset className="gfa-choice-group">
        <legend className="gfa-visually-hidden">{t("general.search")}</legend>
        {SEARCH_ENGINES.map((choice) => (
          <div key={choice}>
            <label className="gfa-checkbox">
              <input type="radio" name="search-engine" checked={engine === choice} onChange={() => onChange(choice)} />
              {t(`general.search.${choice}`)}
            </label>
            <p className="gfa-hint">{t(`general.search.${choice}Hint`)}</p>
          </div>
        ))}
      </fieldset>
    </>
  );
}

/** Where forms' answers go: the service, and its key or address. */
function FormsSettings({
  forms,
  error,
  onChange,
}: {
  forms: FormSettings | undefined;
  error: string | undefined;
  onChange: (forms: FormSettings) => void;
}) {
  const t = useStrings();
  const current: FormSettings = forms ?? { service: "web3forms" };
  const set = (change: Partial<FormSettings>) => onChange({ ...current, ...change });
  return (
    <>
      <h2 id={sectionId("forms")} className="gfa-section-title" tabIndex={-1}>
        {t("forms.title")}
      </h2>
      <p className="gfa-hint">{t("forms.hint")}</p>
      <Field label={t("forms.service")}>
        {(props) => (
          <select
            {...props}
            className="gfa-input"
            value={current.service}
            onChange={(event) => set({ service: event.target.value as FormSettings["service"] })}
          >
            {FORM_SERVICES.map((service) => (
              <option key={service} value={service}>
                {t(`forms.service.${service}`)}
              </option>
            ))}
          </select>
        )}
      </Field>
      {current.service === "web3forms" ? (
        <>
          <TextField
            label={t("forms.accessKey")}
            hint={t("forms.accessKeyHint")}
            error={error}
            spellCheck={false}
            autoComplete="off"
            value={current.accessKey ?? ""}
            onChange={(accessKey) => set({ accessKey })}
          />
          <a className="gfa-hint" href="https://app.web3forms.com/onboarding/create" target="_blank" rel="noreferrer">
            {t("forms.accessKeyLink")}
          </a>
          <label className="gfa-checkbox">
            <input
              type="checkbox"
              checked={current.captcha === true}
              onChange={(event) => set({ captcha: event.target.checked })}
            />
            {t("forms.captcha")}
          </label>
          <p className="gfa-hint">{t("forms.captchaHint")}</p>
        </>
      ) : (
        <TextField
          label={t(current.service === "formspree" ? "forms.formspree" : "forms.address")}
          hint={t(current.service === "formspree" ? "forms.formspreeHint" : "forms.addressHint")}
          error={error}
          type="url"
          placeholder={current.service === "formspree" ? "https://formspree.io/f/" : "https://"}
          spellCheck={false}
          value={current.address ?? ""}
          onChange={(address) => set({ address })}
        />
      )}
    </>
  );
}

/** Validation problems keyed by field path, such as `theme.colors.primary`. */
export function validate(draft: SiteSettings): { settings?: SiteSettings; errors: Record<string, string> } {
  const result = siteSettingsSchema.safeParse(cleanSettings(draft));
  if (result.success) return { settings: result.data, errors: {} };
  return { errors: Object.fromEntries(result.error.issues.map((issue) => [issue.path.join("."), issue.message])) };
}

/** Translated validation message for the `sameAs` profiles field, if any. */
export function sameAsError(errors: Record<string, string>, t: Translate): string | undefined {
  if (errors.sameAs) return t("general.sameAsTooMany");
  if (Object.keys(errors).some((key) => key.startsWith("sameAs."))) return t("general.sameAsInvalid");
  return undefined;
}

/**
 * The loaded settings and redirects as the form would save them, serialized
 * to compare with. Settings the form can't save as they are stay as loaded.
 */
function loadedForm(content: Pick<SiteContent, "settings" | "redirects">): {
  settings: string;
  redirects: string;
} {
  return {
    settings: serializeContent(validate(content.settings).settings ?? content.settings),
    redirects: serializeContent(storedRedirects(filledRedirects(content.redirects ?? []))),
  };
}

/** The time zones this browser knows, such as `America/New_York`. */
function timeZones(current: string): string[] {
  const known = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return [...new Set([...known, "UTC", ...(current ? [current] : [])])].sort();
}

/** The time zone events' times are in, with the computer's own suggested. */
function TimeZoneField({ value, onChange }: { value: string; onChange: (timeZone: string) => void }) {
  const t = useStrings();
  const zones = useMemo(() => timeZones(value), [value]);
  const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <Field label={t("general.timeZone")} hint={t("general.timeZoneHint")}>
      {(props) => (
        <div className="gfa-inline-form">
          <select {...props} className="gfa-input" value={value} onChange={(event) => onChange(event.target.value)}>
            <option value="">{t("general.timeZoneNone")}</option>
            {zones.map((zone) => (
              <option key={zone} value={zone}>
                {zone.replace(/_/g, " ")}
              </option>
            ))}
          </select>
          {own && own !== value && (
            <Button onClick={() => onChange(own)}>
              {t("general.timeZoneUseMine", { zone: own.replace(/_/g, " ") })}
            </Button>
          )}
        </div>
      )}
    </Field>
  );
}

function GeneralTab({
  draft,
  errors,
  formsError,
  onChange,
}: {
  draft: SiteSettings;
  errors: Record<string, string>;
  formsError: string | undefined;
  onChange: (draft: SiteSettings) => void;
}) {
  const t = useStrings();
  const text = (key: "title" | "description" | "url" | "titleTemplate" | "skipLink" | "favicon" | "socialImage") => ({
    value: draft[key] ?? "",
    error: errors[key],
    onChange: (value: string) => onChange({ ...draft, [key]: value }),
  });
  return (
    <div className="gfa-form">
      <FreeServices settings={draft} />
      <TextField label={t("general.siteTitle")} {...text("title")} />
      <TextField label={t("general.description")} hint={t("general.descriptionHint")} {...text("description")} />
      <TextField
        label={t("general.url")}
        hint={t("general.urlHint")}
        type="url"
        placeholder="https://"
        {...text("url")}
      />
      <label className="gfa-checkbox">
        <input
          type="checkbox"
          checked={draft.externalLinksInNewTab === true}
          onChange={(event) => onChange({ ...draft, externalLinksInNewTab: event.target.checked })}
        />
        {t("general.externalLinksInNewTab")}
      </label>
      <p className="gfa-hint">{t("general.externalLinksInNewTabHint")}</p>
      <TextField label={t("general.titleTemplate")} hint={t("general.titleTemplateHint")} {...text("titleTemplate")} />
      <TextField
        label={t("general.skipLink")}
        hint={t("general.skipLinkHint")}
        placeholder={skipLinkDefault(mainLanguage(draft))}
        {...text("skipLink")}
      />
      <TimeZoneField value={draft.timeZone ?? ""} onChange={(timeZone) => onChange({ ...draft, timeZone })} />
      <MediaField
        label={t("general.logo")}
        value={draft.logo?.src ?? ""}
        error={errors["logo.src"]}
        onChange={(src) => onChange({ ...draft, logo: { ...draft.logo, alt: draft.logo?.alt ?? "", src } })}
      />
      <TextField
        label={t("general.logoAlt")}
        value={draft.logo?.alt ?? ""}
        onChange={(alt) => onChange({ ...draft, logo: { ...draft.logo, src: draft.logo?.src ?? "", alt } })}
      />
      {draft.theme.darkMode && (
        <MediaField
          label={t("general.logoDark")}
          hint={t("general.logoDarkHint")}
          value={draft.logo?.darkSrc ?? ""}
          onChange={(darkSrc) =>
            onChange({ ...draft, logo: { src: draft.logo?.src ?? "", alt: draft.logo?.alt ?? "", darkSrc } })
          }
        />
      )}
      <MediaField label={t("general.favicon")} {...text("favicon")} />
      <MediaField label={t("general.socialImage")} {...text("socialImage")} />
      <label className="gfa-checkbox">
        <input
          type="checkbox"
          checked={draft.noAiTraining !== true}
          onChange={(event) => onChange({ ...draft, noAiTraining: !event.target.checked })}
        />
        {t("general.aiTraining")}
      </label>
      <p className="gfa-hint">{t("general.aiTrainingHint")}</p>

      <SearchSettings engine={searchEngine(draft)} onChange={(engine) => onChange({ ...draft, search: { engine } })} />

      <h2 id={sectionId("contact")} className="gfa-section-title" tabIndex={-1}>
        {t("general.contact")}
      </h2>
      <p className="gfa-hint">{t("general.contactHint")}</p>
      <Field label={t("general.address")}>
        {(props) => (
          <textarea
            {...props}
            className="gfa-input"
            rows={3}
            value={draft.contact?.address ?? ""}
            onChange={(event) => onChange({ ...draft, contact: { ...draft.contact, address: event.target.value } })}
          />
        )}
      </Field>
      <TextField
        label={t("general.phone")}
        type="tel"
        value={draft.contact?.phone ?? ""}
        onChange={(phone) => onChange({ ...draft, contact: { ...draft.contact, phone } })}
      />
      <TextField
        label={t("general.email")}
        type="email"
        value={draft.contact?.email ?? ""}
        onChange={(email) => onChange({ ...draft, contact: { ...draft.contact, email } })}
      />
      <Field label={t("general.sameAs")} hint={t("general.sameAsHint")} error={sameAsError(errors, t)}>
        {(props) => (
          <textarea
            {...props}
            className="gfa-input"
            rows={3}
            value={(draft.sameAs ?? []).join("\n")}
            onChange={(event) => {
              const lines = event.target.value.split("\n");
              onChange({ ...draft, sameAs: lines.some((line) => line.trim()) ? lines : undefined });
            }}
          />
        )}
      </Field>

      <FormsSettings forms={draft.forms} error={formsError} onChange={(forms) => onChange({ ...draft, forms })} />

      <ConsentSection
        consent={draft.consent}
        language={draft.language}
        onChange={(consent) => onChange({ ...draft, consent })}
      />
    </div>
  );
}

const HEX = /^#[0-9a-f]{6}$/i;

/** One set of the theme's colors: the light ones, or dark mode's. */
function ColorGrid({
  colors,
  defaults,
  errors,
  errorPrefix,
  onChange,
}: {
  colors: Partial<Record<ThemeColor, string>>;
  defaults: Record<ThemeColor, string>;
  errors: Record<string, string>;
  errorPrefix: string;
  onChange: (name: ThemeColor, value: string) => void;
}) {
  const t = useStrings();
  return (
    <div className="gfa-color-grid">
      {THEME_COLORS.map((name) => {
        const value = colors[name] ?? "";
        const shown = value || defaults[name];
        return (
          <Field key={name} label={t(`theme.color.${name}` as StringKey)} error={errors[`${errorPrefix}.${name}`]}>
            {(props) => (
              <div className="gfa-color-input">
                <input
                  type="color"
                  aria-label={t("theme.pickColor", { name: t(`theme.color.${name}` as StringKey) })}
                  value={HEX.test(shown) ? shown : "#000000"}
                  onChange={(event) => onChange(name, event.target.value)}
                />
                <input
                  {...props}
                  className="gfa-input"
                  value={value}
                  placeholder={`${t("theme.default")}: ${defaults[name]}`}
                  onChange={(event) => onChange(name, event.target.value)}
                />
              </div>
            )}
          </Field>
        );
      })}
    </div>
  );
}

/** Text the colors chosen make hard to read, as the site checks will say when publishing. */
function ContrastNotes({ problems, dark }: { problems: SiteProblem[]; dark: boolean }) {
  const t = useStrings();
  const contrast = problems.flatMap((problem) =>
    problem.kind === "low-contrast" && problem.dark === dark ? [problem] : [],
  );
  if (contrast.length === 0) return null;
  return (
    <StatusMessage as="div" className="gfa-notice">
      <ul className="gfa-check-list">
        {contrast.map((problem) => (
          <li key={`${problem.text} ${problem.background}`}>{describeContrast(t, problem)}</li>
        ))}
      </ul>
    </StatusMessage>
  );
}

const CODE_PREVIEW_PATH = "/__goodfellow-code-preview";

/** Collapsible preview of the site's Code block with the chosen code colors and preview scheme. */
function CodeColorsPreview({
  previewContent,
  previewScheme,
}: {
  previewContent: SiteContent;
  previewScheme: PreviewScheme;
}) {
  const t = useStrings();
  const { site } = useAdmin();
  const [open, setOpen] = useState(false);
  const hasCodeBlock = "Code" in site.description.blocks;
  const sampleComment = t("theme.codePreviewComment");
  const sampleTitle = t("theme.codePreviewTitle");
  const show = useMemo(() => {
    if (!open || !hasCodeBlock) return undefined;
    const sample = [
      `// ${sampleComment}`,
      'import { defineConfig } from "@goodfellow-cms/core";',
      "",
      "export default defineConfig({",
      `  title: ${JSON.stringify(sampleTitle)},`,
      "  port: 4321,",
      "});",
    ].join("\n");
    const page = {
      path: CODE_PREVIEW_PATH,
      file: "content/pages/__goodfellow-code-preview.json",
      content: {
        version: 1 as const,
        data: {
          root: { props: { title: "Code preview" } },
          content: [
            {
              type: "Code",
              props: {
                id: "code-preview",
                code: sample,
                language: "typescript",
                title: "goodfellow.config.tsx",
                colors: "page",
                copyLabel: "",
                className: "my-0",
              },
            },
          ],
        },
      },
    };
    return {
      content: { ...previewContent, pages: [...previewContent.pages, page] },
      path: CODE_PREVIEW_PATH,
      scheme: previewScheme,
      chrome: false,
    };
  }, [open, hasCodeBlock, previewContent, previewScheme, sampleComment, sampleTitle]);

  if (!hasCodeBlock) return null;
  return (
    <details className="gfa-details gfa-code-preview" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t("theme.codePreview")}</summary>
      {open && <InlinePreviewFrame title={t("theme.codePreview")} show={show} />}
    </details>
  );
}

function ThemeTab({
  draft,
  errors,
  previewContent,
  previewScheme,
  fontFiles,
  onChange,
  onAddFont,
}: {
  draft: SiteSettings;
  errors: Record<string, string>;
  previewContent: SiteContent;
  previewScheme: PreviewScheme;
  /** The bytes of the site's own fonts' files added since the tab was loaded. */
  fontFiles: AddedFontFiles;
  onChange: (draft: SiteSettings) => void;
  onAddFont: (draft: SiteSettings, files: AddedFontFiles) => void;
}) {
  const t = useStrings();
  const { theme } = draft;
  useOwnFontsShown(theme, fontFiles);
  const setColor = (name: ThemeColor, value: string) =>
    onChange({ ...draft, theme: { ...theme, colors: { ...theme.colors, [name]: value } } });
  const setDarkColor = (name: ThemeColor, value: string) =>
    onChange({ ...draft, theme: { ...theme, darkColors: { ...theme.darkColors, [name]: value } } });
  const contrast = useMemo(
    () =>
      contrastProblems({
        ...theme,
        colors: filledColors(theme.colors),
        darkColors: filledColors(theme.darkColors),
      }),
    [theme],
  );

  return (
    <div className="gfa-form">
      <h2 className="gfa-section-title">{t("theme.colors")}</h2>
      <ColorGrid
        colors={theme.colors}
        defaults={DEFAULT_THEME_COLORS}
        errors={errors}
        errorPrefix="theme.colors"
        onChange={setColor}
      />
      <ContrastNotes problems={contrast} dark={false} />

      <h2 className="gfa-section-title">{t("theme.darkMode")}</h2>
      <label className="gfa-checkbox">
        <input
          type="checkbox"
          checked={theme.darkMode === true}
          onChange={(event) => onChange({ ...draft, theme: { ...theme, darkMode: event.target.checked } })}
        />
        {t("theme.darkModeOn")}
      </label>
      <p className="gfa-hint">{t("theme.darkModeHint")}</p>
      {theme.darkMode && (
        <fieldset className="gfa-choice-group">
          <legend className="gfa-label">{t("theme.darkColors")}</legend>
          <ColorGrid
            colors={theme.darkColors ?? {}}
            defaults={DEFAULT_DARK_THEME_COLORS}
            errors={errors}
            errorPrefix="theme.darkColors"
            onChange={setDarkColor}
          />
          <ContrastNotes problems={contrast} dark />
        </fieldset>
      )}

      <h2 className="gfa-section-title">{t("theme.code")}</h2>
      <p className="gfa-hint">{t("theme.codeHint")}</p>
      {(["light", "dark"] as const).map((side) => (
        <Field key={side} label={t(side === "light" ? "theme.codeLight" : "theme.codeDark")}>
          {(props) => (
            <select
              {...props}
              className="gfa-input"
              value={theme.code?.[side] ?? DEFAULT_CODE_THEMES[side]}
              onChange={(event) =>
                onChange({ ...draft, theme: { ...theme, code: { ...theme.code, [side]: event.target.value } } })
              }
            >
              {Object.entries(CODE_THEMES[side]).map(([name, label]) => (
                <option key={name} value={name}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </Field>
      ))}
      <label className="gfa-checkbox">
        <input
          type="checkbox"
          checked={theme.code?.background === "site"}
          onChange={(event) =>
            onChange({
              ...draft,
              theme: { ...theme, code: { ...theme.code, background: event.target.checked ? "site" : undefined } },
            })
          }
        />
        {t("theme.codeBackground")}
      </label>
      <p className="gfa-hint">{t("theme.codeBackgroundHint")}</p>
      <CodeColorsPreview previewContent={previewContent} previewScheme={previewScheme} />

      <h2 className="gfa-section-title">{t("theme.fonts")}</h2>
      <p className="gfa-hint">{t("theme.fontsHint")}</p>
      <FontPicker
        label={t("theme.headingFont")}
        value={theme.fonts.heading ?? ""}
        own={theme.fonts.custom}
        error={errors["theme.fonts.heading"]}
        onChange={(heading, headingCategory) =>
          onChange({ ...draft, theme: { ...theme, fonts: { ...theme.fonts, heading, headingCategory } } })
        }
      />
      <FontPicker
        label={t("theme.bodyFont")}
        value={theme.fonts.body ?? ""}
        own={theme.fonts.custom}
        error={errors["theme.fonts.body"]}
        onChange={(body, bodyCategory) =>
          onChange({ ...draft, theme: { ...theme, fonts: { ...theme.fonts, body, bodyCategory } } })
        }
      />
      <OwnFonts
        theme={theme}
        onChange={(next) => onChange({ ...draft, theme: next })}
        onAdd={(font, files) =>
          onAddFont(
            { ...draft, theme: { ...theme, fonts: { ...theme.fonts, custom: [...(theme.fonts.custom ?? []), font] } } },
            files,
          )
        }
      />
      <TextField
        label={t("theme.radius")}
        hint={t("theme.radiusHint")}
        value={theme.radius ?? ""}
        error={errors["theme.radius"]}
        onChange={(radius) => onChange({ ...draft, theme: { ...theme, radius } })}
      />

      <h2 className="gfa-section-title">{t("theme.parts")}</h2>
      <p className="gfa-hint">{t("theme.partsHint")}</p>
      <PartsEditor
        parts={theme.parts}
        errors={errors}
        onChange={(parts) => onChange({ ...draft, theme: { ...theme, parts } })}
      />
    </div>
  );
}

/**
 * Why custom CSS can't be published, or `undefined`: rules that would make the
 * site's build load files (`customCssBuildRules()`), which builds refuse.
 */
export function cssProblem(t: Translate, css: string): string | undefined {
  const rules = customCssBuildRules(css);
  return rules.length > 0 ? t("css.error.buildRules", { rules: listOf(rules) }) : undefined;
}

function CssTab({ css, error, onChange }: { css: string; error?: string; onChange: (css: string) => void }) {
  const t = useStrings();
  return (
    <div className="gfa-form">
      <p className="gfa-hint">{t("css.intro")}</p>
      <Field label={t("css.label")} hint={t("code.editorHint")} error={error}>
        {(props) => (
          <CodeEditor
            label={t("css.label")}
            language="css"
            describedBy={props["aria-describedby"]}
            value={css}
            onChange={onChange}
          />
        )}
      </Field>
    </div>
  );
}

/**
 * What a part of the site's code is for, on a site that asks visitors first:
 * code needed for the site to work loads without asking, and the rest waits
 * for visitors to allow its kind.
 */
function CodePurposeField({
  consent,
  part,
  onChange,
}: {
  consent: ConsentSettings;
  part: "head" | "body";
  onChange: (consent: ConsentSettings) => void;
}) {
  const t = useStrings();
  return (
    <Field label={t(part === "head" ? "code.purpose.head" : "code.purpose.body")} hint={t("code.purposeHint")}>
      {(props) => (
        <select
          {...props}
          className="gfa-input"
          value={consent.code[part]}
          onChange={(event) =>
            onChange({ ...consent, code: { ...consent.code, [part]: event.target.value as CodePurpose } })
          }
        >
          {CODE_PURPOSES.map((purpose) => (
            <option key={purpose} value={purpose}>
              {t(`code.purpose.${purpose}`)}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

function CodeTab({
  code,
  consent,
  headError,
  bodyError,
  onChange,
  onConsentChange,
}: {
  code: SiteCode;
  consent?: ConsentSettings;
  headError?: string;
  bodyError?: string;
  onChange: (code: SiteCode) => void;
  onConsentChange: (consent: ConsentSettings) => void;
}) {
  const t = useStrings();
  const exposed = useSignInExposed();
  return (
    <div className="gfa-form">
      <p className="gfa-hint">{t("code.intro")}</p>
      {exposed && (
        <p className="gfa-notice" role="note">
          {t("code.exposed")}
          {exposed === "site" && ` ${t("code.exposedFix")}`}
        </p>
      )}
      <Field label={t("code.head")} hint={t("code.headHint")} error={headError}>
        {(props) => (
          <CodeEditor
            label={t("code.head")}
            language="html"
            minHeight="12rem"
            describedBy={props["aria-describedby"]}
            value={code.head}
            onChange={(head) => onChange({ ...code, head })}
          />
        )}
      </Field>
      {consent && <CodePurposeField consent={consent} part="head" onChange={onConsentChange} />}
      <Field label={t("code.body")} hint={t("code.bodyHint")} error={bodyError}>
        {(props) => (
          <CodeEditor
            label={t("code.body")}
            language="html"
            minHeight="12rem"
            describedBy={props["aria-describedby"]}
            value={code.body}
            onChange={(body) => onChange({ ...code, body })}
          />
        )}
      </Field>
      {consent && <CodePurposeField consent={consent} part="body" onChange={onConsentChange} />}
    </div>
  );
}

/**
 * Site settings, theme, menus, custom CSS, and the site's own code, with a live
 * preview of the home page (without the code, which never runs in the admin
 * panel). Publishing saves every changed file in one go.
 */
export function SettingsScreen({ tab, section }: { tab: SettingsTab; section?: SettingsSection }) {
  // A link to a section, such as from a block's note in the editor, scrolls down to it.
  useEffect(() => {
    if (tab !== "general" || !section) return;
    const heading = document.getElementById(sectionId(section));
    heading?.scrollIntoView({ block: "start" });
    heading?.focus({ preventScroll: true });
  }, [tab, section]);
  const t = useStrings();
  const publishMessage = usePublishErrorMessage();
  const { publish, reload, mediaPreviews } = useAdmin();
  const { content } = useSiteContent();
  // One history for every tab, so undo takes back the last change wherever it was made.
  const history = useHistory<{
    settings: SiteSettings;
    menus: Menus;
    languageMenus: Record<string, Menus>;
    redirects: Redirect[];
    redirectMessage: string;
    css: string;
    code: SiteCode;
    /** The bytes of the site's own fonts' files added since the tab was loaded, published with the settings. */
    fontFiles: AddedFontFiles;
  }>({
    settings: content.settings,
    menus: content.menus,
    languageMenus: content.languageMenus ?? {},
    redirects: content.redirects ?? [],
    redirectMessage: content.redirectMessage ?? "",
    css: content.customCss,
    code: content.code ?? EMPTY_CODE,
    fontFiles: {},
  });
  const { settings, menus, languageMenus, redirects, redirectMessage, css, code, fontFiles } = history.present;
  const { update } = history;
  const setSettings = useCallback((settings: SiteSettings) => update((form) => ({ ...form, settings })), [update]);
  const setMenus = useCallback((menus: Menus) => update((form) => ({ ...form, menus })), [update]);
  const setLanguageMenus = useCallback(
    (languageMenus: Record<string, Menus>) => update((form) => ({ ...form, languageMenus })),
    [update],
  );
  const setRedirects = useCallback((redirects: Redirect[]) => update((form) => ({ ...form, redirects })), [update]);
  const setRedirectMessage = useCallback(
    (redirectMessage: string) => update((form) => ({ ...form, redirectMessage })),
    [update],
  );
  const setCss = useCallback((css: string) => update((form) => ({ ...form, css })), [update]);
  const setCode = useCallback((code: SiteCode) => update((form) => ({ ...form, code })), [update]);
  const addFont = useCallback(
    (settings: SiteSettings, files: AddedFontFiles) => {
      // Shown from memory, in previews too, until the site has them.
      for (const [path, bytes] of Object.entries(files)) mediaPreviews.remember(path.slice("public".length), bytes);
      update((form) => ({ ...form, settings, fontFiles: { ...form.fontFiles, ...files } }));
    },
    [update, mediaPreviews],
  );
  const [showErrors, setShowErrors] = useState(false);
  const [status, setStatus] = useState<
    | { type: "idle" | "publishing" | "done" | "invalid" }
    | { type: "failed"; reason: "conflict" | "error"; error: unknown }
  >({ type: "idle" });

  const validation = useMemo(() => validate(settings), [settings]);
  const asks = settings.consent !== undefined;
  const headError = useMemo(() => headCodeProblem(t, code.head, asks), [t, code.head, asks]);
  const cssError = useMemo(() => cssProblem(t, css), [t, css]);
  const bodyError = asks && endsHeldTemplate(code.body) ? t("code.error.template") : undefined;
  const formsError = useMemo(() => formsProblem(t, settings.forms), [t, settings.forms]);
  // Rows left empty aren't saved.
  const savedRedirects = useMemo(() => storedRedirects(filledRedirects(redirects)), [redirects]);
  // What's loaded, as the form would save it, so values it tidies (an empty
  // address, a switch stored as off, a theme's or an import's spelling) aren't changes.
  const loaded = useMemo(() => loadedForm(content), [content]);
  const redirectsInvalid = useMemo(() => redirectProblems(savedRedirects).some(Boolean), [savedRedirects]);
  // Addresses with pages, as builds have them, which win over redirects.
  const pages = useSitePages(content);
  const taken = useMemo(() => pages.map((page) => page.path), [pages]);
  const changes = useMemo(() => {
    const result: FileChange[] = [];
    if (validation.settings && serializeContent(validation.settings) !== loaded.settings) {
      result.push(siteSettingsFileChange(validation.settings));
      // The site's own fonts' files, added and taken out, with the settings that name them.
      result.push(...customFontFileChanges(content.settings.theme, validation.settings.theme, fontFiles));
    }
    if (
      serializeContent(menus) !== serializeContent(content.menus) ||
      serializeContent(languageMenus) !== serializeContent(content.languageMenus ?? {})
    ) {
      result.push(menusFileChange({ menus, languageMenus }));
    }
    if (
      serializeContent(savedRedirects) !== loaded.redirects ||
      redirectMessage.trim() !== (content.redirectMessage ?? "").trim()
    ) {
      result.push(redirectsFileChange({ redirects: savedRedirects, message: redirectMessage }));
    }
    if (storedCss(css) !== storedCss(content.customCss)) result.push(customCssFileChange(css));
    result.push(...codeFileChanges(code, content.code));
    return result;
  }, [validation, loaded, menus, languageMenus, savedRedirects, redirectMessage, css, code, content, fontFiles]);

  const dirty = changes.length > 0 || !validation.settings;
  // "Published." goes after a few seconds, or as soon as anything changes.
  const hidePublished = useCallback(
    () => setStatus((current) => (current.type === "done" ? { type: "idle" } : current)),
    [],
  );
  useEffect(() => {
    if (dirty) hidePublished();
  }, [dirty, hidePublished]);
  useUnsavedChanges(dirty);

  const onPublish = async () => {
    setShowErrors(true);
    if (
      !validation.settings ||
      !menusFileSchema.safeParse({ version: 1, menus, languages: languageMenus }).success ||
      languagesProblem(t, settings, content) ||
      headError ||
      bodyError ||
      cssError ||
      formsError ||
      redirectsInvalid
    ) {
      setStatus({ type: "invalid" });
      return;
    }
    if (changes.length === 0) return;
    setStatus({ type: "publishing" });
    const result = await publish(changes, t("settings.message"));
    if (result.ok) setStatus({ type: "done" });
    else if (result.reason === "checks") setStatus({ type: "idle" });
    else setStatus({ type: "failed", reason: result.reason, error: result.error });
  };

  // The preview shows unpublished changes as they're made.
  const previewSettings = validation.settings ?? content.settings;
  const home = content.pages.find((page) => page.path === "/");
  // Light or dark, shared with every preview in the admin panel.
  const previewScheme = usePreviewScheme();
  // The home page as the changes would leave it, a moment after each change.
  const previewContent = useMemo<SiteContent>(
    () => ({ ...content, settings: previewSettings, menus, languageMenus, customCss: css }),
    [content, previewSettings, menus, languageMenus, css],
  );
  const shownContent = useDebounced(previewContent, 300);
  const previewShow = useMemo(
    () => ({ content: shownContent, path: "/", scheme: previewScheme }),
    [shownContent, previewScheme],
  );
  const errors = showErrors ? validation.errors : {};

  return (
    <div className="gfa-split">
      <div className="gfa-split-main">
        <div className="gfa-screen-header">
          <h1>{t(tabLabels[tab])}</h1>
          <div className="gfa-header-actions">
            <Button variant="ghost" title={t("action.undoHint")} disabled={!history.canUndo} onClick={history.undo}>
              {t("action.undo")}
            </Button>
            <Button variant="ghost" title={t("action.redoHint")} disabled={!history.canRedo} onClick={history.redo}>
              {t("action.redo")}
            </Button>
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
        {status.type === "invalid" && <ErrorMessage message={t("publish.invalid")} />}
        {status.type === "failed" && (
          <ErrorMessage
            message={publishMessage(status.reason, status.error)}
            error={status.error}
            action={
              status.reason === "conflict" ? (
                <Button onClick={() => void reload()}>{t("action.reload")}</Button>
              ) : undefined
            }
          />
        )}

        {tab === "general" && (
          <GeneralTab
            draft={settings}
            errors={errors}
            formsError={showErrors ? formsError : undefined}
            onChange={setSettings}
          />
        )}
        {tab === "theme" && (
          <ThemeTab
            draft={settings}
            errors={errors}
            previewContent={shownContent}
            previewScheme={previewScheme}
            fontFiles={fontFiles}
            onChange={setSettings}
            onAddFont={addFont}
          />
        )}
        {tab === "languages" && (
          <LanguagesTab draft={settings} content={content} showErrors={showErrors} onChange={setSettings} />
        )}
        {tab === "menus" && (
          <MenusTab
            settings={content.settings}
            menus={menus}
            languageMenus={languageMenus}
            onMenusChange={setMenus}
            onLanguageMenusChange={setLanguageMenus}
          />
        )}
        {tab === "redirects" && (
          <RedirectsEditor
            redirects={redirects}
            message={redirectMessage}
            taken={taken}
            showErrors={showErrors}
            onChange={setRedirects}
            onMessageChange={setRedirectMessage}
          />
        )}
        {tab === "css" && <CssTab css={css} error={showErrors ? cssError : undefined} onChange={setCss} />}
        {tab === "code" && (
          <CodeTab
            code={code}
            consent={settings.consent}
            headError={showErrors ? headError : undefined}
            bodyError={showErrors ? bodyError : undefined}
            onChange={setCode}
            onConsentChange={(consent) => setSettings({ ...settings, consent })}
          />
        )}
      </div>

      <section className="gfa-split-preview" aria-label={t("settings.preview")}>
        <h2 className="gfa-visually-hidden">{t("settings.preview")}</h2>
        {home ? (
          <PreviewFrame title={t("settings.preview")} show={previewShow} />
        ) : (
          <>
            {previewSettings.theme.darkMode && <PreviewSchemeSwitch className="gfa-preview-scheme-floating" />}
            <p className="gfa-hint">{t("settings.previewEmpty")}</p>
          </>
        )}
      </section>
    </div>
  );
}
