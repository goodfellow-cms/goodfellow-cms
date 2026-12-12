import { classNameField, useParts, withKeywords, withParts } from "@goodfellow-cms/react";
import type { ComponentConfig, RichText } from "@puckeditor/core";
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

type Kind = "info" | "warning" | "success" | "urgent";

export interface NoticeProps {
  kind: Kind;
  title: string;
  text: RichText;
  className: string;
}

const icons = { info: InfoIcon, warning: TriangleAlertIcon, success: CircleCheckIcon, urgent: TriangleAlertIcon };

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
      className: classNameField,
    },
    defaultProps: { kind: "info", title: "Please note", text: "<p>Say what's changed.</p>", className: "" },
    render: ({ kind, title, text, className }) => {
      const part = useParts();
      const Icon = icons[kind];
      return (
        <div className={part("gf-shadcn-notice", "mx-auto w-full max-w-3xl px-4 py-4", className)}>
          <Alert
            role={kind === "urgent" ? "alert" : "note"}
            variant={kind === "urgent" ? "destructive" : "default"}
            className={part("gf-shadcn-notice-box", kindClasses[kind])}
          >
            <Icon aria-hidden="true" />
            {title && (
              <AlertTitle className={part("gf-shadcn-notice-title", "line-clamp-none font-heading")}>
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
    "gf-shadcn-notice-text": "Notice's text",
  },
);

export default withKeywords(Notice, ["notice", "alert", "callout", "warning", "info", "banner"]);
