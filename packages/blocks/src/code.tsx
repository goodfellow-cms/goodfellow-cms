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
 */
export function CodeView({
  html,
  title,
  copyLabel,
  className,
}: {
  html: string;
  title?: string;
  copyLabel?: string;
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
      <div
        className="overflow-x-auto text-sm [&_pre]:m-0 [&_pre]:p-4"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: only HTML a block made here (`wasMadeHere()`)
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {copyLabel && (
        <CopyButton
          label={copyLabel}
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
      className: classNameField,
    },
    defaultProps: {
      code: 'console.log("Hello!");',
      language: "javascript",
      title: "",
      colors: "page",
      copyLabel: "Copy code",
      className: "",
    },
    resolveData: async ({ props }, { metadata }) => {
      const style = codeStyle((metadata.site as SiteSettings | undefined)?.theme);
      const shiki = await loadHighlighter(style);
      return { props: { ...props, html: highlightCode(shiki, props.code, props.language, props.colors, style) } };
    },
    // Only what resolveData highlighted here, never what the page's file says: until then, or where it's never
    // called, the code as text.
    render: ({ code, language, html, title, copyLabel, className }) => {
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
          className={className}
        />
      );
    },
  },
  CODE_PARTS,
);
