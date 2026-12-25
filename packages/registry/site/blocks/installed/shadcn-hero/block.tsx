import {
  classNameField,
  mediaField,
  SiteImage,
  SiteLink,
  useParts,
  withKeywords,
  withParts,
} from "@goodfellow-cms/react";
import type { ComponentConfig } from "@puckeditor/core";
import { buttonVariants } from "@/components/ui/button";

type Layout = "centered" | "beside";
type HeadingLevel = "h1" | "h2";

export interface HeroProps {
  title: string;
  text: string;
  image: string;
  imageAlt: string;
  layout: Layout;
  /** The page's main heading, or a section's, where the page has its own main heading above. */
  headingLevel?: HeadingLevel;
  primaryLabel: string;
  primaryLink: string;
  secondaryLabel: string;
  secondaryLink: string;
  className: string;
}

/** A large heading at the top of a page, with text, up to two buttons, and a picture. */
const Hero: ComponentConfig<HeroProps> = withParts(
  {
    label: "Hero",
    fields: {
      title: { type: "text", label: "Heading", contentEditable: true },
      text: { type: "textarea", label: "Text", contentEditable: true },
      image: mediaField("Picture"),
      imageAlt: { type: "text", label: "Description of the picture for screen readers" },
      layout: {
        type: "radio",
        label: "Layout",
        options: [
          { label: "Centered, picture below", value: "centered" },
          { label: "Picture beside the text", value: "beside" },
        ],
      },
      headingLevel: {
        type: "radio",
        label: "Kind of heading",
        options: [
          { label: "The page's main heading", value: "h1" },
          { label: "A section heading", value: "h2" },
        ],
      },
      primaryLabel: { type: "text", label: "Main button" },
      primaryLink: { type: "text", label: "Main button links to" },
      secondaryLabel: { type: "text", label: "Second button (optional)" },
      secondaryLink: { type: "text", label: "Second button links to" },
      className: classNameField,
    },
    defaultProps: {
      title: "Welcome",
      text: "Say in a sentence or two what this site is about.",
      image: "",
      imageAlt: "",
      layout: "centered",
      headingLevel: "h1",
      primaryLabel: "Find out more",
      primaryLink: "/about",
      secondaryLabel: "",
      secondaryLink: "",
      className: "",
    },
    render: ({
      title,
      text,
      image,
      imageAlt,
      layout,
      headingLevel,
      primaryLabel,
      primaryLink,
      secondaryLabel,
      secondaryLink,
      className,
    }) => {
      const part = useParts();
      const beside = layout === "beside";
      const Heading = headingLevel === "h2" ? "h2" : "h1";
      return (
        <section className={part("gf-shadcn-hero", "mx-auto w-full max-w-6xl px-4 py-16 md:py-24", className)}>
          <div
            className={part(
              "gf-shadcn-hero-layout",
              "flex flex-col gap-10",
              beside ? "md:flex-row md:items-center" : "items-center text-center",
            )}
          >
            <div
              className={part(
                "gf-shadcn-hero-text",
                "flex flex-col gap-6",
                beside ? "md:flex-1" : "max-w-3xl items-center",
              )}
            >
              <Heading
                className={part("gf-shadcn-hero-heading", "text-4xl font-bold tracking-tight text-balance md:text-6xl")}
              >
                {title}
              </Heading>
              {text && (
                <p className={part("gf-shadcn-hero-intro", "text-lg text-muted-foreground md:text-xl")}>{text}</p>
              )}
              {(primaryLabel || secondaryLabel) && (
                <div className={part("gf-shadcn-hero-buttons", ["flex flex-wrap gap-3", !beside && "justify-center"])}>
                  {primaryLabel && (
                    <SiteLink
                      href={primaryLink || "/"}
                      className={part("gf-shadcn-hero-button", buttonVariants({ size: "lg" }))}
                    >
                      {primaryLabel}
                    </SiteLink>
                  )}
                  {secondaryLabel && (
                    <SiteLink
                      href={secondaryLink || "/"}
                      className={part("gf-shadcn-hero-button", buttonVariants({ size: "lg", variant: "outline" }))}
                    >
                      {secondaryLabel}
                    </SiteLink>
                  )}
                </div>
              )}
            </div>
            {image && (
              <SiteImage
                src={image}
                alt={imageAlt}
                sizes={beside ? "(min-width: 48rem) 50vw, 100vw" : "(min-width: 56rem) 56rem, 100vw"}
                className={part(
                  "gf-shadcn-hero-image",
                  "w-full rounded-xl object-cover",
                  beside ? "md:w-1/2" : "max-w-4xl",
                )}
              />
            )}
          </div>
        </section>
      );
    },
  },
  {
    "gf-shadcn-hero": "Hero",
    "gf-shadcn-hero-layout": "Text and picture",
    "gf-shadcn-hero-text": "Text",
    "gf-shadcn-hero-heading": "Heading",
    "gf-shadcn-hero-intro": "Introduction",
    "gf-shadcn-hero-buttons": "Buttons",
    "gf-shadcn-hero-button": "Button",
    "gf-shadcn-hero-image": "Picture",
  },
);

export default withKeywords(Hero, ["hero", "banner", "header", "intro", "landing"]);
