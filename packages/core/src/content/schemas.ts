import { z } from "zod";
import { wallClock } from "../calendar.js";
import { COMMENTS_ID, COMMENTS_REPO, DISQUS_SHORTNAME, garrulAddress } from "../comments.js";
import { CUSTOM_FONT_ADDRESS, MAX_CUSTOM_FONTS, MAX_FONT_FILES } from "../custom-fonts.js";
import { SEARCH_ENGINES } from "../search.js";
import { PLAUSIBLE_DOMAIN, STATS_PURPOSES, statsAddress, UMAMI_ID } from "../stats.js";
import { addressPatternProblem } from "./paths.js";

/** Theme color names. They map to shadcn-compatible CSS variables (`primaryForeground` → `--primary-foreground`). */
export const THEME_COLORS = [
  "background",
  "foreground",
  "primary",
  "primaryForeground",
  "secondary",
  "secondaryForeground",
  "muted",
  "mutedForeground",
  "accent",
  "accentForeground",
  "border",
] as const;

export type ThemeColor = (typeof THEME_COLORS)[number];

/** The functions a color may use, by name, which load nothing; `""` is plain parentheses, as in `calc((1 + 2) * 3)`. */
const COLOR_FUNCTIONS = new Set([
  "",
  "rgb",
  "rgba",
  "hsl",
  "hsla",
  "hwb",
  "lab",
  "lch",
  "oklab",
  "oklch",
  "color",
  "color-mix",
  "light-dark",
  "contrast-color",
  "calc",
  "min",
  "max",
  "clamp",
  "var",
  "env",
  "alpha",
  // CSS's math functions, which relative colors use on their channels, as in `oklch(from navy l c round(h, 10))`.
  "round",
  "mod",
  "rem",
  "abs",
  "sign",
  "sin",
  "cos",
  "tan",
  "asin",
  "acos",
  "atan",
  "atan2",
  "pow",
  "sqrt",
  "hypot",
  "log",
  "exp",
]);

/** Whether every function in a color is one of `COLOR_FUNCTIONS`, read in one pass. */
function onlyColorFunctions(value: string): boolean {
  let name = "";
  for (const char of value.toLowerCase()) {
    if (char === "(") {
      if (!COLOR_FUNCTIONS.has(name)) return false;
      name = "";
    } else if (/[a-z0-9-]/.test(char)) name += char;
    else name = "";
  }
  return true;
}

/**
 * A CSS color such as `#1e3a8a`, `rgb(30 58 138)` or `oklch(0.4 0.1 260)`.
 * Restricted to characters colors actually use, so a value can't break out of
 * the stylesheet it's written into.
 */
const cssColor = z
  .string()
  .regex(/^[#a-zA-Z0-9(),.%\s/+-]{1,100}$/, "must be a CSS color, such as #1e3a8a or rgb(30 58 138)")
  // A hex color, a color function, or a named color, never `url(…)`, which a background would load.
  .regex(
    /^\s*(#[0-9a-fA-F]{3,8}|(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark|contrast-color)\([^()]*(\([^()]*\)[^()]*)*\)|[a-zA-Z]+)\s*$/,
    "must be a CSS color, such as #1e3a8a or rgb(30 58 138)",
  )
  // The pattern lets a color function hold others, so `color-mix()` takes `rgb()`; none of them may be `url()`.
  .refine(onlyColorFunctions, "must be a CSS color, such as #1e3a8a or rgb(30 58 138)");

/** A Google Fonts family name, such as `Inter` or `Cinzel Decorative`. */
const fontFamily = z.string().regex(/^[a-zA-Z0-9 ]{1,60}$/, "must be a font name, such as Inter or Cinzel Decorative");

/** A Shiki theme's name, such as `github-light`; `CODE_THEMES` lists the ones Goodfellow offers. */
const codeThemeName = z.string().regex(/^[a-z0-9-]{1,60}$/, "must be a code theme's name, such as github-light");

/** Google Fonts' kinds of font, which say what a font falls back to while it loads. */
export const FONT_CATEGORIES = ["sans-serif", "serif", "display", "handwriting", "monospace"] as const;
export type FontCategory = (typeof FONT_CATEGORIES)[number];

/**
 * One file of a site's own font: its address in the media library's fonts
 * folder, its weight (or, for a variable font, the weights from `weight` to
 * `weightTo`), and whether it's italic.
 */
const customFontFileSchema = z
  .object({
    src: z.string().regex(CUSTOM_FONT_ADDRESS, "must be a font in the media library's fonts folder"),
    weight: z.number().int().min(1).max(1000),
    weightTo: z.number().int().min(1).max(1000).optional(),
    style: z.enum(["normal", "italic"]).optional(),
  })
  .refine((file) => file.weightTo === undefined || file.weightTo > file.weight, {
    message: "a variable font's weights must go from lighter to heavier",
    path: ["weightTo"],
  });

/** A site's own fonts: each family once, with its files. */
const customFontsSchema = z
  .array(
    z.object({
      family: fontFamily,
      category: z.enum(FONT_CATEGORIES).optional(),
      files: z.array(customFontFileSchema).min(1).max(MAX_FONT_FILES),
    }),
  )
  .max(MAX_CUSTOM_FONTS)
  .refine((fonts) => new Set(fonts.map((font) => font.family.toLowerCase())).size === fonts.length, {
    message: "each font's name can be used once",
  });

export type CustomFontFile = z.infer<typeof customFontFileSchema>;
export type CustomFont = z.infer<typeof customFontsSchema>[number];

/** A CSS length, such as `0.5rem` or `0`. */
const cssLength = z.string().regex(/^\d*\.?\d+(px|rem|em)?$/, "must be a size, such as 0.5rem or 8px");

/** A block's part's name, such as `gf-heading` or `gf-card-title`, which blocks put on that part. */
const PART_NAME = /^gf-[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Whether text is a part's name, such as `gf-card-title`. */
export function isPartName(name: string): boolean {
  return PART_NAME.test(name);
}

const partName = z.string().regex(PART_NAME, "must be a part's name, such as gf-card-title");

/** Classes for a part, such as `rounded-xl shadow-sm`: Tailwind's, or the site's own from its custom CSS. */
const partClasses = z
  .string()
  .max(1000)
  .regex(/^[^<>\p{Cc}]*$/u, "must be CSS classes, such as rounded-xl shadow-sm");

export const themeSchema = z.object({
  colors: z.partialRecord(z.enum(THEME_COLORS), cssColor).default({}),
  /**
   * Whether pages follow the visitor's light or dark setting. Off by default:
   * a site is light only until its owner turns this on in Site Settings.
   */
  darkMode: z.boolean().optional(),
  /** The theme's colors in dark mode. Colors left out are `DEFAULT_DARK_THEME_COLORS`'. Kept while dark mode is off. */
  darkColors: z.partialRecord(z.enum(THEME_COLORS), cssColor).optional(),
  fonts: z
    .object({
      heading: fontFamily.optional(),
      body: fontFamily.optional(),
      /** What kind of font each is, from Google Fonts' list, so pages fall back to a similar one. Sans serif if left out. */
      headingCategory: z.enum(FONT_CATEGORIES).optional(),
      bodyCategory: z.enum(FONT_CATEGORIES).optional(),
      /** The site's own fonts, uploaded as WOFF2 (`custom-fonts.ts`), which `heading` and `body` can name. */
      custom: customFontsSchema.optional(),
    })
    .default({}),
  radius: cssLength.optional(),
  /**
   * How code is colored: the themes for code in light colors and in dark
   * colors (`CODE_THEMES`; others fall back to `DEFAULT_CODE_THEMES`), and
   * whether code that's colored like the page keeps its theme's background
   * (`theme`, the default) or takes the site's panel color (`site`, `--muted`).
   */
  code: z
    .object({
      light: codeThemeName.optional(),
      dark: codeThemeName.optional(),
      background: z.enum(["theme", "site"]).optional(),
    })
    .optional(),
  /**
   * Classes for blocks' named parts (`gf-heading`, `gf-card-title`, …), which
   * come after a block's own and before what editors choose, so the site's
   * look can change every block of a kind at once.
   */
  parts: z.record(partName, partClasses).optional(),
});

/**
 * A language's code, as BCP 47 writes it, such as `es` or `pt-BR`: what
 * `<html lang>` says, and, in lowercase, the start of its pages' addresses.
 */
const LANGUAGE_CODE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
export const languageCode = z.string().regex(LANGUAGE_CODE, "must be a language's code, such as es or pt-BR");

/** Whether text is a language's code, such as `es` or `pt-BR`. */
export function isLanguageCode(code: string): boolean {
  return LANGUAGE_CODE.test(code);
}

/** The site's wording in one of its other languages. Left out, a setting is the main language's. */
/** What the notice asking visitors before loading other sites' content says, and the words in held-back players' place. */
const consentWords = {
  /** The notice's text. */
  message: z.string(),
  /** The button that agrees. */
  accept: z.string(),
  /** The button that doesn't. */
  decline: z.string(),
  /** Shown in place of each player held back; `{site}` is where it's from, such as `youtube-nocookie.com`. */
  held: z.string(),
  /** The button there, which agrees and shows it. */
  show: z.string(),
  /** The words of the link to the privacy page. */
  policyLabel: z.string(),
  /** The button that shows the choices, one for each kind of content the site asks about. */
  choose: z.string(),
  /** The button that keeps the choices made. */
  save: z.string(),
  /** Each kind's choice (`CONSENT_KINDS`). */
  content: z.string(),
  statistics: z.string(),
  marketing: z.string(),
};

/** The notice's words until an owner changes them, in English. */
export const CONSENT_DEFAULTS = {
  message:
    "This site shows videos, forms and other content from other sites, which can set cookies and see that you visited. Is that all right with you?",
  accept: "Allow",
  decline: "No, thanks",
  held: "This comes from {site}, which can set cookies.",
  show: "Allow and show it",
  policyLabel: "Privacy",
  choose: "Choose",
  save: "Save my choices",
  content: "Videos, maps, forms and other content from other sites",
  statistics: "Statistics that count visits, to improve the site",
  marketing: "Advertising",
} as const;

export type ConsentWords = { [Word in keyof typeof CONSENT_DEFAULTS]: string };

/** The notice's words until an owner changes them, by language, for the languages there are words for. */
const CONSENT_DEFAULTS_IN: Record<string, ConsentWords> = {
  es: {
    message:
      "Este sitio muestra vídeos, formularios y otros contenidos de otros sitios, que pueden guardar cookies y saber que lo has visitado. ¿Te parece bien?",
    accept: "Permitir",
    decline: "No, gracias",
    held: "Esto viene de {site}, que puede guardar cookies.",
    show: "Permitir y mostrarlo",
    policyLabel: "Privacidad",
    choose: "Elegir",
    save: "Guardar mis elecciones",
    content: "Vídeos, mapas, formularios y otros contenidos de otros sitios",
    statistics: "Estadísticas que cuentan las visitas, para mejorar el sitio",
    marketing: "Publicidad",
  },
};

/** The notice's words until an owner changes them, in a language (`es`, `es-MX`), or in English where there are none in it. */
export function consentDefaults(language: string | undefined): ConsentWords {
  const code = language?.toLowerCase().split("-")[0];
  return (code && CONSENT_DEFAULTS_IN[code]) || CONSENT_DEFAULTS;
}

/** The skip link's words until an owner changes them, by language, for the languages there are words for. */
const SKIP_LINK_DEFAULTS: Record<string, string> = { en: "Skip to content", es: "Saltar al contenido" };

/** The skip link's words until an owner changes them, in a language (`es`, `es-MX`), or in English where there are none. */
export function skipLinkDefault(language: string | undefined): string {
  const code = language?.toLowerCase().split("-")[0];
  return (code && SKIP_LINK_DEFAULTS[code]) || "Skip to content";
}

/**
 * Consent settings with the words left as they come in language `from`
 * (English unless it's given) in `language`'s own words, where it has some.
 * Words an owner changed stay as they are.
 */
export function consentInLanguage<Settings extends ConsentWords>(
  consent: Settings,
  language: string | undefined,
  from?: string,
): Settings {
  const defaults = consentDefaults(language);
  const was = consentDefaults(from);
  if (defaults === was) return consent;
  const words = Object.keys(CONSENT_DEFAULTS) as Array<keyof ConsentWords>;
  return {
    ...consent,
    ...Object.fromEntries(words.filter((word) => consent[word] === was[word]).map((word) => [word, defaults[word]])),
  };
}

/**
 * What visitors can allow one at a time: other sites' content (players,
 * maps, forms, and their scripts), statistics and advertising. Other sites'
 * content is always asked about; the others only where the site's code is for them.
 */
export const CONSENT_KINDS = ["content", "statistics", "marketing"] as const;

export type ConsentKind = (typeof CONSENT_KINDS)[number];

/** What the site's code (Site Settings → Code) is for: one of `CONSENT_KINDS`, or `needed`, which loads without asking. */
export const CODE_PURPOSES = ["needed", ...CONSENT_KINDS] as const;

export type CodePurpose = (typeof CODE_PURPOSES)[number];

/** How many days a visitor's answer lasts until a site that doesn't say asks again: about six months. */
export const CONSENT_DAYS = 180;

/** The longest a visitor's answer may last: 13 months, the most European regulators accept. */
export const MAX_CONSENT_DAYS = 395;

const codePurpose = z.enum(CODE_PURPOSES).default("content");

export const consentSchema = z.object({
  message: consentWords.message.default(CONSENT_DEFAULTS.message),
  accept: consentWords.accept.default(CONSENT_DEFAULTS.accept),
  decline: consentWords.decline.default(CONSENT_DEFAULTS.decline),
  held: consentWords.held.default(CONSENT_DEFAULTS.held),
  show: consentWords.show.default(CONSENT_DEFAULTS.show),
  /** The site's privacy page, such as `/privacy`, which the notice links to. */
  policy: z.string().optional(),
  policyLabel: consentWords.policyLabel.default(CONSENT_DEFAULTS.policyLabel),
  choose: consentWords.choose.default(CONSENT_DEFAULTS.choose),
  save: consentWords.save.default(CONSENT_DEFAULTS.save),
  content: consentWords.content.default(CONSENT_DEFAULTS.content),
  statistics: consentWords.statistics.default(CONSENT_DEFAULTS.statistics),
  marketing: consentWords.marketing.default(CONSENT_DEFAULTS.marketing),
  /** How many days a visitor's answer lasts before they're asked again. */
  days: z.number().int().min(1).max(MAX_CONSENT_DAYS).default(CONSENT_DAYS),
  /** What the site's code in the page head and at the end of the page is for. */
  code: z.object({ head: codePurpose, body: codePurpose }).default({ head: "content", body: "content" }),
});

export type ConsentSettings = z.output<typeof consentSchema>;

/**
 * What the site asks visitors about, in `CONSENT_KINDS`' order: other sites'
 * content always, the kinds its code is for, and statistics where it counts
 * visits (`stats`) and hasn't said the counting needs no agreement.
 */
export function consentKinds(consent: ConsentSettings, stats?: { purpose?: string }): ConsentKind[] {
  const used = new Set<string>(["content", consent.code.head, consent.code.body]);
  // Visit counts wait for visitors to allow statistics, unless the site says they need no agreement.
  if (stats && stats.purpose !== "needed") used.add("statistics");
  return CONSENT_KINDS.filter((kind) => used.has(kind));
}

/** What a part of the site's code waits for visitors to allow: its kind, or `false` where it loads without asking. */
export function heldCode(consent: ConsentSettings | undefined, part: "head" | "body"): ConsentKind | false {
  if (!consent) return false;
  const purpose = consent.code[part];
  return purpose === "needed" ? false : purpose;
}

const settingsTranslation = z.object({
  title: z.string().optional(),
  description: z.string().optional(),
  titleTemplate: z.string().optional(),
  /** The consent notice's words in the language. */
  consent: z.object(consentWords).partial().optional(),
  /** The skip link's words in the language. */
  skipLink: z.string().optional(),
});

/** An address visit counts load from or send to, as `statsAddress()` accepts it. */
const statsAddressSchema = z.string().refine((value) => statsAddress(value) === value, "must be an https:// address");

const statsPurpose = z.enum(STATS_PURPOSES).optional();

export const siteSettingsSchema = z
  .object({
    version: z.literal(1),
    title: z.string().default("My site"),
    description: z.string().default(""),
    /** The site's public address, such as `https://example.org`. Used for the sitemap and link previews. */
    url: z.url({ protocol: /^https?$/ }).optional(),
    /**
     * Asks search engines not to list any of the site's pages. Usually set only
     * where a copy of the site is built, such as a staging site, with
     * `GOODFELLOW_NO_INDEX` (`site-copy.ts`), so it never reaches the main site.
     */
    noIndex: z.boolean().optional(),
    /**
     * Whether pages' full addresses (their canonical address, the sitemap's,
     * `hreflang`'s, feeds', and structured data's) end with `/`, as
     * `https://example.org/about/`. Set only where the site is built, from the
     * config's `trailingSlash` or Next.js's, through `GOODFELLOW_TRAILING_SLASH`
     * (`TRAILING_SLASH_VARIABLE`), so it follows how the host serves pages;
     * never stored. On where it's missing.
     */
    trailingSlash: z.boolean().optional(),
    /**
     * Asks AI companies' crawlers that collect pages to train their models
     * (`AI_TRAINING_CRAWLERS`) to leave the whole site alone, in `robots.txt`.
     * Search engines still list it. Off where it's missing.
     */
    noAiTraining: z.boolean().optional(),
    /**
     * The words of the link at the top of each page with a site header that skips
     * to its content, in the main language. Without them, `skipLinkDefault()`'s.
     */
    skipLink: z.string().optional(),
    /** The site's main language, whose pages are at the root of its address. */
    language: z.string().default("en"),
    /** The main language's name as visitors see it in a language switch, such as "English". Worked out from its code if left out. */
    languageName: z.string().optional(),
    /**
     * The site's other languages, in the order a language switch lists them.
     * Each one's pages are under its code, such as `/es/…`, and link to the
     * main language's page they translate.
     */
    languages: z
      .array(z.object({ code: languageCode, name: z.string().optional() }))
      .optional()
      .superRefine((languages, ctx) => {
        const seen = new Set<string>();
        (languages ?? []).forEach((language, index) => {
          const prefix = language.code.toLowerCase();
          if (seen.has(prefix)) ctx.addIssue({ code: "custom", path: [index, "code"], message: "is listed twice" });
          seen.add(prefix);
        });
      }),
    /** The site's title, description, and title template in each of its other languages, by code. */
    translations: z.record(z.string(), settingsTranslation).optional(),
    favicon: z.string().optional(),
    logo: z
      .object({
        src: z.string(),
        alt: z.string().default(""),
        /** The logo shown in dark mode, such as a light version, where the site has dark mode. */
        darkSrc: z.string().optional(),
      })
      .optional(),
    /** How page titles appear in browser tabs. `%s` is replaced by the page title. */
    titleTemplate: z.string().default("%s"),
    /** Image shown when a page is shared on social media, unless the page sets its own. */
    socialImage: z.string().optional(),
    /** Whether links to other sites open in a new tab, wherever they are: menus, buttons, rich text, and Markdown. */
    externalLinksInNewTab: z.boolean().optional(),
    /** The time zone events' times are in, such as `America/New_York`. Without one, times are shown as they're written. */
    timeZone: z
      .string()
      .refine(
        (zone) => {
          try {
            new Intl.DateTimeFormat("en", { timeZone: zone });
            return true;
          } catch {
            return false;
          }
        },
        // Anything else would be read as UTC, putting scheduled changes and events hours out without a word.
        { message: "isn't a time zone: it should be one such as Europe/London or America/New_York" },
      )
      .optional(),
    /** How to get in touch, shown by the Contact details block wherever it's placed. */
    contact: z
      .object({
        /** A postal address; line breaks are kept. */
        address: z.string().optional(),
        phone: z.string().optional(),
        email: z.string().optional(),
      })
      .optional(),
    /**
     * Other web addresses that represent the same organization (such as GitHub,
     * LinkedIn, Wikipedia, or social profiles), written into `Organization.sameAs`
     * structured data so search engines and AI tools recognize the organization.
     */
    sameAs: z
      .array(z.url({ protocol: /^https?$/ }))
      .max(20)
      .optional(),
    /** Where forms' answers go (see `formTarget()`). Web3Forms unless another service is chosen. */
    forms: z
      .object({
        service: z.enum(["web3forms", "formspree", "other"]).default("web3forms"),
        /** Web3Forms' access key, which sends answers to the email address it was made for. */
        accessKey: z.string().optional(),
        /** Formspree's form address or ID, or another service's address forms post to. */
        address: z.string().optional(),
        /** Whether Web3Forms forms show hCaptcha, which loads Web3Forms' script on pages with a form. */
        captcha: z.boolean().optional(),
      })
      .optional(),
    /**
     * Where visitors' comments are kept, as the Comments block shows them:
     * through Giscus, a public GitHub repository's discussions in one category,
     * by Disqus, its site's shortname, or by Garrul, its Worker's origin.
     */
    comments: z
      .union([
        z.object({
          repo: z.string().regex(COMMENTS_REPO),
          repoId: z.string().regex(COMMENTS_ID),
          category: z.string(),
          categoryId: z.string().regex(COMMENTS_ID),
        }),
        z.object({ disqus: z.string().regex(DISQUS_SHORTNAME) }),
        z.object({ garrul: z.string().refine((value) => garrulAddress(value) === value) }),
      ])
      .optional(),
    /**
     * Where visits are counted, without cookies: Plausible (the site's domain
     * there and its script), Umami (the website's id and its script) or
     * GoatCounter (where visits are sent, and its script where it isn't
     * GoatCounter's own). `stats.ts` writes the script and the dashboard's
     * address. `purpose` `needed` loads it without asking on a site that asks
     * visitors first; otherwise it waits for them to allow statistics.
     */
    stats: z
      .discriminatedUnion("service", [
        z.object({
          service: z.literal("plausible"),
          domain: z.string().regex(PLAUSIBLE_DOMAIN),
          script: statsAddressSchema,
          purpose: statsPurpose,
        }),
        z.object({
          service: z.literal("umami"),
          website: z.string().regex(UMAMI_ID),
          script: statsAddressSchema,
          purpose: statsPurpose,
        }),
        z.object({
          service: z.literal("goatcounter"),
          endpoint: statsAddressSchema,
          script: statsAddressSchema.optional(),
          purpose: statsPurpose,
        }),
      ])
      .optional(),
    /**
     * Whether pages ask visitors before loading other sites' content: players
     * from YouTube, Vimeo, and other sites, Google Forms, hCaptcha, and the site's
     * custom code wait until they agree. Asks only where it's set.
     */
    consent: consentSchema.optional(),
    /**
     * What searches the site's pages where a page has a Search block
     * (`searchEngine()`, `SEARCH_ENGINES`): Pagefind on the website where it
     * doesn't say, MiniSearch on the website and in apps, or Pagefind on the
     * website and MiniSearch in apps.
     */
    search: z.object({ engine: z.enum(SEARCH_ENGINES) }).optional(),
    theme: themeSchema.default({ colors: {}, fonts: {} }),
  })
  // The notice's words, where an owner hasn't changed them, are in the site's main language.
  .transform((settings) =>
    settings.consent ? { ...settings, consent: consentInLanguage(settings.consent, settings.language) } : settings,
  );

export type SiteSettings = z.output<typeof siteSettingsSchema> & {
  /**
   * Set only on the settings a page in another language is shown with
   * (`localizedSettings()`), whose `language` is the page's: the site's main
   * language. Never stored.
   */
  mainLanguage?: string;
};
export type Theme = SiteSettings["theme"];

const menuLink = z.object({
  label: z.string(),
  href: z.string(),
});

const menuItem = menuLink.extend({
  children: z.array(menuLink).optional(),
});

export const menusFileSchema = z.object({
  version: z.literal(1),
  menus: z.record(z.string(), z.array(menuItem)).default({}),
  /** The menus in the site's other languages, by code. A language without a menu of its own shows the main language's. */
  languages: z.record(z.string(), z.record(z.string(), z.array(menuItem))).optional(),
});

export type MenusFile = z.output<typeof menusFileSchema>;

/** How the site updates Goodfellow (`content/updates.json`). */
export const updateSettingsSchema = z.object({
  version: z.literal(1),
  /** Whether the nightly update installs fixes on its own. */
  automatic: z.boolean().default(true),
  /** Releases updates never install on their own, such as one the site went back from. */
  skip: z.array(z.string()).default([]),
});

export type UpdateSettings = z.output<typeof updateSettingsSchema>;
export type Menus = MenusFile["menus"];
export type MenuItem = z.output<typeof menuItem>;

const componentData = z.looseObject({
  type: z.string().min(1),
  props: z.looseObject({ id: z.string().min(1) }),
});

/** Puck page data. Only the outline is checked here; blocks validate their own props. */
export const puckDataSchema = z.looseObject({
  root: z.looseObject({ props: z.record(z.string(), z.unknown()).optional() }).default({}),
  content: z.array(componentData).default([]),
});

/** A wall-clock date and time in the site's time zone, `YYYY-MM-DDTHH:MM`, as scheduled changes use. */
const scheduleTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "must be a date and time written as YYYY-MM-DDTHH:MM")
  .refine((value) => wallClock(value) !== undefined, "must be a date and time that exists");

/**
 * When a page or entry is on the site (see `schedule.ts`): from `showFrom`,
 * and until `hideAfter`, each in the site's time zone. Either can be left out.
 */
const scheduleShape = {
  showFrom: scheduleTime.optional(),
  hideAfter: scheduleTime.optional(),
  /** Not on the site until someone publishes it: new pages, duplicates, and translations start so. */
  notPublished: z.literal(true).optional(),
};

/**
 * Which page or item a translation translates (`translationOf`: a page's
 * address, or an item's name in its collection), and a hash of it as it was
 * when it was translated (`translatedFrom`, see `translationHash()`), which
 * says whether the translation is out of date.
 */
const translationShape = {
  translationOf: z.string().optional(),
  translatedFrom: z.string().optional(),
};

function checkSchedule(file: { showFrom?: string; hideAfter?: string }, ctx: z.RefinementCtx) {
  if (file.showFrom && file.hideAfter && file.hideAfter <= file.showFrom) {
    ctx.addIssue({ code: "custom", path: ["hideAfter"], message: "must be after showFrom" });
  }
}

export const pageFileSchema = z
  .object({
    version: z.literal(1),
    ...scheduleShape,
    ...translationShape,
    data: puckDataSchema,
  })
  .superRefine(checkSchedule);

export type PageFile = z.output<typeof pageFileSchema>;

/** The header and footer use the same format as pages, without a schedule. */
export const layoutFileSchema = z.object({
  version: z.literal(1),
  data: puckDataSchema,
});
export type LayoutFile = z.output<typeof layoutFileSchema>;

/** A synced block: its name for editors, and the blocks every page that shows it shows. */
export const syncedBlockFileSchema = z.object({
  version: z.literal(1),
  title: z.string().trim().min(1).max(200),
  data: puckDataSchema,
});
export type SyncedBlockFile = z.output<typeof syncedBlockFileSchema>;

/** The kinds of information an entry can hold. */
export const FIELD_TYPES = [
  "text",
  "textarea",
  "richtext",
  "number",
  "date",
  "event",
  "link",
  "image",
  "select",
  "tags",
  "yesno",
  "item",
  "images",
  "file",
  "group",
] as const;

export type FieldType = (typeof FIELD_TYPES)[number];

/** The kinds of information each row of a repeating group (`group`) can hold. */
export const GROUP_FIELD_TYPES = ["text", "textarea", "number", "date", "link", "image", "yesno"] as const;
export type GroupFieldType = (typeof GROUP_FIELD_TYPES)[number];

/** The most fields a repeating group's rows can have. */
export const MAX_GROUP_FIELDS = 10;

/** A field's name, which also makes its placeholder: `speaker` → `{speaker}`. */
const fieldName = z
  .string()
  .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/, "must use lowercase letters, numbers, and hyphens, starting with a letter");

const fieldOption = z.object({
  value: z.string().min(1),
  label: z.string(),
});

const groupField = z.object({
  name: fieldName,
  label: z.string().min(1),
  type: z.enum(GROUP_FIELD_TYPES),
});

export type GroupField = z.output<typeof groupField>;

const collectionField = z.object({
  name: fieldName,
  label: z.string().min(1),
  type: z.enum(FIELD_TYPES),
  /** Entries can't be published with this field empty. */
  required: z.boolean().optional(),
  /** Help shown under the field when editing an entry. */
  hint: z.string().optional(),
  /** The choices for a `select` field, or the tags a `tags` field offers. */
  options: z.array(fieldOption).optional(),
  /** For a link to items (`item`): the collection whose items it links to, by its folder name. */
  collection: z.string().optional(),
  /** For a link to items: whether it links to several items, as a list, rather than one. */
  multiple: z.boolean().optional(),
  /** For a repeating group (`group`): the fields each of its rows has. */
  fields: z.array(groupField).max(MAX_GROUP_FIELDS).optional(),
});

export type CollectionField = z.output<typeof collectionField>;
export type FieldOption = z.output<typeof fieldOption>;

/** Every collection has a title field, used for entries' names in lists and in the admin panel. */
export const TITLE_FIELD = "title";

export const collectionFileSchema = z
  .object({
    version: z.literal(1),
    /** What the collection is called, such as "Videos". */
    name: z.string().min(1),
    /** What one entry is called, such as "Video". */
    entryName: z.string().min(1),
    /**
     * The address of each entry's page, such as `/videos/{slug}`. Collections
     * without one have no pages of their own and are only shown in lists.
     */
    path: z.string().optional(),
    /**
     * The address of each item's page in the site's other languages, by code,
     * such as `{ es: "/es/noticias/{slug}" }`. Left out, it's `path` under the
     * language's code: `/es/news/{slug}`.
     */
    languagePaths: z.record(z.string(), z.string()).optional(),
    fields: z.array(collectionField).min(1),
    /** How entries are ordered in the admin panel and, by default, in lists. Defaults to by title. */
    sort: z.object({ field: fieldName, order: z.enum(["asc", "desc"]) }).optional(),
    /**
     * Stores entries as Markdown files (`<slug>.md`) instead of JSON. `body` names the
     * formatted-text field that is the file's Markdown; the other fields are its front matter.
     */
    markdown: z.object({ body: fieldName }).optional(),
    /**
     * Makes the collection a calendar: `when` names its event field, and `place`
     * and `summary` the fields calendars show beside each event. Builds write
     * its events as calendar files visitors can subscribe to.
     */
    calendar: z.object({ when: fieldName, place: fieldName.optional(), summary: fieldName.optional() }).optional(),
    /**
     * Who the items' pages are for: `members` keeps every item for the site's
     * members, which only a full-stack site's server can enforce, and leaves
     * them out of the site's search, feeds, calendar files, and content API.
     * Left out, they're for everyone.
     */
    visibility: z.enum(["everyone", "members"]).optional(),
    /** The Puck layout every entry's page uses. */
    template: puckDataSchema.default({ root: {}, content: [] }),
  })
  .superRefine((file, ctx) => {
    const names = new Set<string>();
    file.fields.forEach((field, index) => {
      if (names.has(field.name)) {
        ctx.addIssue({ code: "custom", path: ["fields", index, "name"], message: `is used by more than one field` });
      }
      names.add(field.name);
      if ((field.type === "select" || field.type === "tags") && !field.options?.length) {
        ctx.addIssue({ code: "custom", path: ["fields", index, "options"], message: "must list at least one choice" });
      }
      if (field.type === "item" && !field.collection) {
        ctx.addIssue({ code: "custom", path: ["fields", index, "collection"], message: "must name a collection" });
      }
      if (field.type === "group") {
        const rows = field.fields ?? [];
        if (rows.length === 0) {
          ctx.addIssue({ code: "custom", path: ["fields", index, "fields"], message: "must list at least one field" });
        }
        const seen = new Set<string>();
        rows.forEach((row, rowIndex) => {
          if (seen.has(row.name)) {
            ctx.addIssue({
              code: "custom",
              path: ["fields", index, "fields", rowIndex, "name"],
              message: "is used by more than one field",
            });
          }
          seen.add(row.name);
        });
      }
    });
    const title = file.fields.find((field) => field.name === TITLE_FIELD);
    if (title?.type !== "text") {
      ctx.addIssue({ code: "custom", path: ["fields"], message: `must include a text field named "${TITLE_FIELD}"` });
    }
    if (file.path !== undefined) {
      const problem = addressPatternProblem(file.path);
      if (problem) ctx.addIssue({ code: "custom", path: ["path"], message: problem });
    }
    for (const [code, pattern] of Object.entries(file.languagePaths ?? {})) {
      // A page's language is read from its address, so a language's items' addresses start with its code,
      // in lowercase as addresses are (`languagePrefix()`, which imports this file): /pt-br/ for pt-BR.
      const prefix = `/${code.toLowerCase()}/`;
      const problem =
        addressPatternProblem(pattern) ??
        (pattern.startsWith(prefix) ? undefined : `must start with "${prefix}", the language's own address.`);
      if (problem) ctx.addIssue({ code: "custom", path: ["languagePaths", code], message: problem });
    }
    if (file.sort && !names.has(file.sort.field)) {
      ctx.addIssue({ code: "custom", path: ["sort", "field"], message: "must be one of the collection's fields" });
    }
    if (file.calendar) {
      const typeOf = (name: string | undefined) => file.fields.find((field) => field.name === name)?.type;
      if (typeOf(file.calendar.when) !== "event") {
        ctx.addIssue({
          code: "custom",
          path: ["calendar", "when"],
          message: "must be one of the collection's date and time fields",
        });
      }
      if (file.calendar.place !== undefined && !["text", "textarea"].includes(typeOf(file.calendar.place) ?? "")) {
        ctx.addIssue({
          code: "custom",
          path: ["calendar", "place"],
          message: "must be one of the collection's text fields",
        });
      }
      if (
        file.calendar.summary !== undefined &&
        !["text", "textarea", "richtext"].includes(typeOf(file.calendar.summary) ?? "")
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["calendar", "summary"],
          message: "must be one of the collection's text fields",
        });
      }
    }
    if (file.markdown) {
      const body = file.fields.find((field) => field.name === file.markdown?.body);
      if (body?.type !== "richtext") {
        ctx.addIssue({
          code: "custom",
          path: ["markdown", "body"],
          message: "must be one of the collection's formatted-text fields",
        });
      }
      // Front matter holds the version beside the fields, so no field can have its name.
      if (names.has("version")) {
        ctx.addIssue({
          code: "custom",
          path: ["fields"],
          message: 'can\'t include a field named "version" when entries are Markdown files',
        });
      }
    }
  });

export type CollectionFile = z.output<typeof collectionFileSchema>;

/** One entry: its field values, keyed by field name. Checked against its collection's fields when loaded. */
export const entryFileSchema = z
  .object({
    version: z.literal(1),
    ...scheduleShape,
    /** The item's language, one of the site's other languages. Left out, it's the main language. */
    inLanguage: languageCode.optional(),
    ...translationShape,
    fields: z.record(z.string(), z.unknown()).default({}),
  })
  .superRefine(checkSchedule);

export type EntryFile = z.output<typeof entryFileSchema>;
