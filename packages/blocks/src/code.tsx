import { codeStyle, type SiteSettings } from "@goodfellow-cms/core";
import { classNameField, useParts, withParts } from "@goodfellow-cms/react";
import type { ComponentConfig } from "@puckeditor/core";
import { CopyButton } from "./copy-button.js";
import {
  CODE_LANGUAGES,
  type CodeColors,
  type CodeLanguage,
  codeLanguage,
  highlightCode,
  loadHighlighter,
} from "./highlight.js";
import { escapedHtml, wasMadeHere } from "./made-html.js";
import { options } from "./options.js";
import { CODE_PARTS } from "./parts.js";

/**
 * Highlighted code, as a `<pre>` from `highlightCode()` (or plain, escaped by
 * the caller), with a button that copies its text. Shared by the Code block and code in Markdown.
 * Wide code scrolls sideways, so keyboard users can focus it to scroll, and
 * screen readers hear it by its title, or `label` where it has none. After
 * a copy, screen readers hear `copiedLabel`.
 */
export function CodeView({
  html,
  title,
  copyLabel,
  copiedLabel = "Copied",
  label = "Code",
  className,
}: {
  html: string;
  title?: string;
  copyLabel?: string;
  copiedLabel?: string;
  label?: string;
  className?: string;
}) {
  const part = useParts();
  return (
    <figure
      className={part(
        "gf-code",
        // Focus on the code is drawn over it (`after:`), since the code's own background would cover a shadow under it.
        "group relative my-6 overflow-hidden rounded-lg border border-border after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] has-[>div:focus-visible]:after:shadow-[inset_0_0_0_2px_var(--color-foreground),inset_0_0_0_4px_var(--color-background)]",
        className,
      )}
    >
      {title && (
        <figcaption
          className={part(
            "gf-code-title",
            "border-b border-border bg-muted px-4 py-2 font-mono text-sm text-muted-foreground",
          )}
        >
          {title}
        </figcaption>
      )}
      {/* biome-ignore lint/a11y/useSemanticElements: a named group, not a fieldset, which is for a form's fields; not a region, since a page's code blocks often share a name, which regions mustn't */}
      <div
        // biome-ignore lint/a11y/noNoninteractiveTabindex: wide code scrolls, which keyboard users can only do once it has focus
        tabIndex={0}
        role="group"
        aria-label={title || label}
        // The figure clips what's outside it, so focus is drawn inside it, as a line of the text's color and a
        // band of the background's over the code (the figure's `after:`), since the ring's color can be the code's
        // own. The outline is there only for forced colors, which draw a transparent outline and no shadows.
        className="overflow-x-auto text-sm focus-visible:-outline-offset-2 focus-visible:shadow-none focus-visible:outline-transparent [&_pre]:m-0 [&_pre]:p-4"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: only HTML a block made here (`wasMadeHere()`)
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {copyLabel && (
        <CopyButton
          label={copyLabel}
          copiedLabel={copiedLabel}
          className={part(
            "gf-code-copy",
            "absolute top-2 right-2 rounded-md border border-border bg-background/80 p-1.5 text-muted-foreground transition hover:text-foreground focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100",
          )}
        />
      )}
    </figure>
  );
}

export interface CodeProps {
  code: string;
  language: CodeLanguage;
  title: string;
  colors: CodeColors;
  copyLabel: string;
  /** What screen readers hear once the code is copied. "Copied" where it's missing. */
  copiedLabel?: string;
  /** The code's name for screen readers where it has no title. "Code" where it's missing. */
  label?: string;
  /** The highlighted code, filled in when the page is built. */
  html?: string;
  className: string;
}

/** Code shown with syntax highlighting, such as a command to run or a file to write. */
export const Code: ComponentConfig<CodeProps> = withParts(
  {
    label: "Code",
    fields: {
      code: { type: "textarea", label: "Code" },
      language: { type: "select", label: "Language", options: options(CODE_LANGUAGES) },
      title: { type: "text", label: "Title, such as a file name" },
      colors: {
        type: "radio",
        label: "Colors",
        options: options({ page: "Like the page", light: "Light", dark: "Dark" }),
      },
      copyLabel: { type: "text", label: "Copy button's label (leave empty for no button)" },
      copiedLabel: { type: "text", label: "What screen readers hear once it's copied" },
      label: { type: "text", label: "The code's name for screen readers, when it has no title" },
      className: classNameField,
    },
    defaultProps: {
      code: 'console.log("Hello!");',
      language: "javascript",
      title: "",
      colors: "page",
      copyLabel: "Copy code",
      copiedLabel: "Copied",
      label: "Code",
      className: "",
    },
    resolveData: async ({ props }, { metadata }) => {
      const style = codeStyle((metadata.site as SiteSettings | undefined)?.theme);
      const shiki = await loadHighlighter(style);
      return { props: { ...props, html: highlightCode(shiki, props.code, props.language, props.colors, style) } };
    },
    // Only what resolveData highlighted here, never what the page's file says: until then, or where it's never
    // called, the code as text.
    render: ({ code, language, html, title, copyLabel, copiedLabel, label, className }) => {
      const lang = codeLanguage(language ?? "") ?? "text";
      return (
        <CodeView
          html={
            wasMadeHere(html)
              ? html
              : `<pre data-language="${lang}"><code class="language-${lang}">${escapedHtml(code ?? "")}</code></pre>`
          }
          title={title || undefined}
          copyLabel={copyLabel || undefined}
          copiedLabel={copiedLabel || undefined}
          label={label || undefined}
          className={className}
        />
      );
    },
  },
  CODE_PARTS,
);
