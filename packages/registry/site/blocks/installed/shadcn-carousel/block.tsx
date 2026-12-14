import { classNameField, mediaField, useParts, withKeywords, withParts } from "@goodfellow-cms/react";
import type { ComponentConfig } from "@puckeditor/core";
import { ImageCarousel } from "./image-carousel";

interface Slide {
  image: string;
  alt: string;
  caption: string;
}

export interface CarouselProps {
  slides: Slide[];
  loop: boolean;
  /** What screen readers call the buttons, in the site's language. */
  previousLabel?: string;
  nextLabel?: string;
  className: string;
}

/** Pictures shown one at a time, with buttons to move between them. */
const Carousel: ComponentConfig<CarouselProps> = withParts(
  {
    label: "Image carousel",
    fields: {
      slides: {
        type: "array",
        label: "Pictures",
        arrayFields: {
          image: mediaField("Picture"),
          alt: { type: "text", label: "Description for screen readers" },
          caption: { type: "text", label: "Caption" },
        },
        defaultItemProps: { image: "", alt: "", caption: "" },
        getItemSummary: (slide, index) => slide.caption || slide.alt || `Picture ${(index ?? 0) + 1}`,
      },
      loop: {
        type: "radio",
        label: "Start again after the last picture",
        options: [
          { label: "Yes", value: true },
          { label: "No", value: false },
        ],
      },
      previousLabel: { type: "text", label: "Previous button, for screen readers" },
      nextLabel: { type: "text", label: "Next button, for screen readers" },
      className: classNameField,
    },
    defaultProps: {
      slides: [],
      loop: true,
      previousLabel: "Previous picture",
      nextLabel: "Next picture",
      className: "",
    },
    render: ({ slides, loop, previousLabel, nextLabel, className, puck }) => {
      const part = useParts();
      const shown = slides.filter((slide) => slide.image);
      if (shown.length === 0 && !puck?.isEditing) return <></>;
      const image = part("gf-shadcn-carousel-image", "aspect-video w-full rounded-xl object-cover");
      return (
        <section className={part("gf-shadcn-carousel", "mx-auto w-full max-w-4xl px-4 py-8 sm:px-14", className)}>
          {shown.length > 0 ? (
            <ImageCarousel
              slides={shown}
              loop={loop}
              labels={{ previous: previousLabel || "Previous picture", next: nextLabel || "Next picture" }}
              classes={{
                image,
                caption: part("gf-shadcn-carousel-caption", "mt-2 text-center text-sm text-muted-foreground"),
              }}
            />
          ) : (
            <div
              className={part(
                "gf-shadcn-carousel-image",
                "flex aspect-video w-full items-center justify-center rounded-xl border border-dashed border-border bg-muted text-sm text-muted-foreground",
              )}
            >
              Add pictures to the carousel.
            </div>
          )}
        </section>
      );
    },
  },
  {
    "gf-shadcn-carousel": "Carousel",
    "gf-shadcn-carousel-image": "Picture",
    "gf-shadcn-carousel-caption": "Caption",
  },
);

export default withKeywords(Carousel, ["carousel", "slider", "gallery", "pictures", "slideshow"]);
