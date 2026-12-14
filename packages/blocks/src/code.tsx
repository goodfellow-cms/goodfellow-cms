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
      <div
        // biome-ignore lint/a11y/noNoninteractiveTabindex: allows keyboard users to scroll wide code blocks
        tabIndex={0}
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
    render: ({ code, html, title, copyLabel, className }) => (
      <CodeView
        html={wasMadeHere(html) ? html : `<pre><code>${escapedHtml(code ?? "")}</code></pre>`}
        title={title || undefined}
        copyLabel={copyLabel || undefined}
        className={className}
      />
    ),
  },
  CODE_PARTS,
);
