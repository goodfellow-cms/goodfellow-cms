import { classNameField, useParts, withKeywords, withParts } from "@goodfellow-cms/react";
import type { ComponentConfig, RichText } from "@puckeditor/core";
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

type Kind = "info" | "warning" | "success" | "urgent";

export interface NoticeProps {
  kind: Kind;
  title: string;
  text: RichText;
  /** The word before the heading that says what kind of notice it is, so it isn't told by color and icon alone. */
  kindWords?: Partial<Record<Kind, string>>;
  className: string;
}

const icons = { info: InfoIcon, warning: TriangleAlertIcon, success: CircleCheckIcon, urgent: TriangleAlertIcon };

const KIND_WORDS: Record<Kind, string> = { info: "Note", warning: "Warning", success: "Good news", urgent: "Urgent" };

const kindClasses: Record<Kind, string> = {
  info: "border-primary/30 bg-muted/40 [&>svg]:text-primary",
  warning: "border-amber-500/50 bg-amber-50/70 dark:bg-amber-950/30 [&>svg]:text-amber-700 dark:[&>svg]:text-amber-400",
  success:
    "border-emerald-600/40 bg-emerald-50/70 dark:bg-emerald-950/30 [&>svg]:text-emerald-700 dark:[&>svg]:text-emerald-400",
  urgent: "border-destructive/50 bg-destructive/5",
};

/** A short message that stands out, such as a closure or a change of times. */
const Notice: ComponentConfig<NoticeProps> = withParts(
  {
    label: "Notice",
    fields: {
      kind: {
        type: "select",
        label: "Kind",
        options: [
          { label: "Information", value: "info" },
          { label: "Warning", value: "warning" },
          { label: "Good news", value: "success" },
          { label: "Urgent", value: "urgent" },
        ],
      },
      title: { type: "text", label: "Heading", contentEditable: true },
      text: { type: "richtext", label: "Text", contentEditable: true },
      // Notices saved before these words existed have no word before their heading, as before, rather than
      // English ones on a site in another language.
      kindWords: {
        type: "object",
        metadata: { noDefault: true },
        label: "Word before the heading, for each kind",
        objectFields: {
          info: { type: "text", label: "Information" },
          warning: { type: "text", label: "Warning" },
          success: { type: "text", label: "Good news" },
          urgent: { type: "text", label: "Urgent" },
        },
      },
      className: classNameField,
    },
    defaultProps: {
      kind: "info",
      title: "Please note",
      text: "<p>Say what's changed.</p>",
      kindWords: KIND_WORDS,
      className: "",
    },
    render: ({ kind, title, text, kindWords, className }) => {
      const part = useParts();
      const Icon = icons[kind];
      const word = kindWords?.[kind];
      return (
        <div className={part("gf-shadcn-notice", "mx-auto w-full max-w-3xl px-4 py-4", className)}>
          {/* A note, not an alert: it's part of the page, so screen readers needn't break off to read it. */}
          <Alert
            role="note"
            variant={kind === "urgent" ? "destructive" : "default"}
            className={part("gf-shadcn-notice-box", [
              kindClasses[kind],
              // Urgent text in the destructive color itself, darker in light mode, rather than at 90%.
              kind === "urgent" && "*:data-[slot=alert-description]:text-destructive",
            ])}
          >
            <Icon aria-hidden="true" />
            {(word || title) && (
              <AlertTitle className={part("gf-shadcn-notice-title", "line-clamp-none font-heading")}>
                {word && (
                  <span className={part("gf-shadcn-notice-kind", "font-semibold")}>{title ? `${word}: ` : word}</span>
                )}
                {title}
              </AlertTitle>
            )}
            <AlertDescription>
              <div className={part("gf-shadcn-notice-text", "gf-prose")}>{text}</div>
            </AlertDescription>
          </Alert>
        </div>
      );
    },
  },
  {
    "gf-shadcn-notice": "Notice",
    "gf-shadcn-notice-box": "Notice's box",
    "gf-shadcn-notice-title": "Notice's title",
    "gf-shadcn-notice-kind": "Notice's kind",
    "gf-shadcn-notice-text": "Notice's text",
  },
);

export default withKeywords(Notice, ["notice", "alert", "callout", "warning", "info", "banner"]);
