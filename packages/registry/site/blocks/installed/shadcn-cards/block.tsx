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
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";

type Columns = "2" | "3" | "4";

interface CardItem {
  title: string;
  text: string;
  image: string;
  imageAlt: string;
  linkLabel: string;
  link: string;
}

export interface CardsProps {
  title: string;
  intro: string;
  columns: Columns;
  cards: CardItem[];
  className: string;
}

const columnClasses: Record<Columns, string> = {
  "2": "sm:grid-cols-2",
  "3": "sm:grid-cols-2 lg:grid-cols-3",
  "4": "sm:grid-cols-2 lg:grid-cols-4",
};

/** How wide a card is in the window, for each number of columns. */
const cardSizes: Record<Columns, string> = {
  "2": "(min-width: 40rem) 50vw, 100vw",
  "3": "(min-width: 64rem) 33vw, (min-width: 40rem) 50vw, 100vw",
  "4": "(min-width: 64rem) 25vw, (min-width: 40rem) 50vw, 100vw",
};

/** A grid of cards, each with a picture, a heading, text, and a link. */
const Cards: ComponentConfig<CardsProps> = withParts(
  {
    label: "Cards",
    fields: {
      title: { type: "text", label: "Heading" },
      intro: { type: "textarea", label: "Introduction" },
      columns: {
        type: "radio",
        label: "Cards in a row",
        options: [
          { label: "2", value: "2" },
          { label: "3", value: "3" },
          { label: "4", value: "4" },
        ],
      },
      cards: {
        type: "array",
        label: "Cards",
        arrayFields: {
          title: { type: "text", label: "Heading" },
          text: { type: "textarea", label: "Text" },
          image: mediaField("Picture"),
          imageAlt: { type: "text", label: "Description of the picture for screen readers" },
          linkLabel: { type: "text", label: "Link text" },
          link: { type: "text", label: "Links to" },
        },
        defaultItemProps: {
          title: "A card",
          text: "Say something about it.",
          image: "",
          imageAlt: "",
          linkLabel: "",
          link: "",
        },
        getItemSummary: (card) => card.title || "Card",
      },
      className: classNameField,
    },
    defaultProps: {
      title: "",
      intro: "",
      columns: "3",
      cards: [
        { title: "First", text: "Say something about it.", image: "", imageAlt: "", linkLabel: "", link: "" },
        { title: "Second", text: "Say something about it.", image: "", imageAlt: "", linkLabel: "", link: "" },
        { title: "Third", text: "Say something about it.", image: "", imageAlt: "", linkLabel: "", link: "" },
      ],
      className: "",
    },
    render: ({ title, intro, columns, cards, className }) => {
      const part = useParts();
      const CardHeading = title ? "h3" : "h2";
      return (
        <section className={part("gf-shadcn-cards", "mx-auto w-full max-w-6xl px-4 py-12", className)}>
          {(title || intro) && (
            <div className={part("gf-shadcn-cards-header", "mb-8 flex max-w-3xl flex-col gap-3")}>
              {title && (
                <h2 className={part("gf-shadcn-cards-heading", "text-3xl font-bold tracking-tight text-balance")}>
                  {title}
                </h2>
              )}
              {intro && <p className={part("gf-shadcn-cards-intro", "text-lg text-muted-foreground")}>{intro}</p>}
            </div>
          )}
          <div className={part("gf-shadcn-cards-grid", "grid gap-6", columnClasses[columns])}>
            {cards.map((card, index) => (
              // Cards have no ids of their own, and their order is all that tells them apart.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              <Card key={index} className={part("gf-shadcn-cards-card", ["overflow-hidden", card.image && "pt-0"])}>
                {card.image && (
                  <SiteImage
                    src={card.image}
                    alt={card.imageAlt}
                    loading="lazy"
                    sizes={cardSizes[columns] ?? cardSizes["3"]}
                    className={part("gf-shadcn-cards-image", "aspect-video w-full object-cover")}
                  />
                )}
                <CardHeader className="flex-1">
                  <CardTitle className={part("gf-shadcn-cards-title", "font-heading text-xl")}>
                    <CardHeading>{card.title}</CardHeading>
                  </CardTitle>
                  {card.text && (
                    <CardDescription className={part("gf-shadcn-cards-text", "text-base")}>{card.text}</CardDescription>
                  )}
                </CardHeader>
                {card.linkLabel && (
                  <CardFooter>
                    <SiteLink
                      href={card.link || "/"}
                      className={part("gf-shadcn-cards-link", buttonVariants({ variant: "outline" }))}
                    >
                      {card.linkLabel}
                    </SiteLink>
                  </CardFooter>
                )}
              </Card>
            ))}
          </div>
        </section>
      );
    },
  },
  {
    "gf-shadcn-cards": "Cards",
    "gf-shadcn-cards-header": "Heading and introduction",
    "gf-shadcn-cards-heading": "Heading",
    "gf-shadcn-cards-intro": "Introduction",
    "gf-shadcn-cards-grid": "Grid of cards",
    "gf-shadcn-cards-card": "Card",
    "gf-shadcn-cards-image": "Card's picture",
    "gf-shadcn-cards-title": "Card's heading",
    "gf-shadcn-cards-text": "Card's text",
    "gf-shadcn-cards-link": "Card's link",
  },
);

export default withKeywords(Cards, ["cards", "grid", "features", "tiles"]);
