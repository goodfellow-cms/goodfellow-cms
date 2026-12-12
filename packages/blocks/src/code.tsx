import { codeStyle, type SiteSettings } from "@goodfellow-cms/core";
import { classNameField, useParts, withParts } from "@goodfellow-cms/react";
import type { ComponentConfig } from "@puckeditor/core";
import { CopyButton } from "./copy-button.js";
import { CODE_LANGUAGES, type CodeColors, type CodeLanguage, highlightCode, loadHighlighter } from "./highlight.js";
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
      className={part("gf-code", "group relative my-6 overflow-hidden rounded-lg border border-border", className)}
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
        className="overflow-x-auto text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&_pre]:m-0 [&_pre]:p-4"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: wide code scrolls, which keyboard users can only do once it has focus
        tabIndex={0}
        role="group"
        aria-label={title || label}
        // biome-ignore lint/security/noDangerouslySetInnerHtml: only HTML a block made here (`wasMadeHere()`)
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {copyLabel && (
        <CopyButton
          label={copyLabel}
          copiedLabel={copiedLabel}
          className={part(
            "gf-code-copy",
            "absolute top-2 right-2 rounded-md border border-border bg-background/80 p-1.5 text-muted-foreground opacity-0 transition group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100",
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
    render: ({ code, html, title, copyLabel, copiedLabel, label, className }) => (
      <CodeView
        html={wasMadeHere(html) ? html : `<pre><code>${escapedHtml(code ?? "")}</code></pre>`}
        title={title || undefined}
        copyLabel={copyLabel || undefined}
        copiedLabel={copiedLabel || undefined}
        label={label || undefined}
        className={className}
      />
    ),
  },
  CODE_PARTS,
);
