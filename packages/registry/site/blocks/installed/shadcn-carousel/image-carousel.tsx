"use client";

import { SiteImage } from "@goodfellow-cms/react";
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from "@/components/ui/carousel";

/** Runs with Preact as well as React, so sites whose Client Components all do load Preact instead (see Islands). */
export const worksWithPreact = true;

/** The pictures, one at a time, with previous and next buttons, and their parts' classes from the block. */
export function ImageCarousel({
  slides,
  loop,
  labels,
  classes,
}: {
  slides: Array<{ image: string; alt: string; caption: string }>;
  loop: boolean;
  labels: { previous: string; next: string };
  classes: { image: string; caption: string };
}) {
  return (
    <Carousel aria-label="Image carousel" opts={{ loop }}>
      <CarouselContent>
        {slides.map((slide, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: pictures have no ids of their own
          <CarouselItem key={index}>
            <figure>
              <SiteImage
                src={slide.image}
                alt={slide.alt}
                // The others are out of sight at first, so what's on the screen comes before them. They don't wait to
                // be near it, since a slide only is as it comes into view, and would come in empty.
                loading={index === 0 ? "lazy" : undefined}
                fetchPriority={index === 0 ? undefined : "low"}
                sizes="(min-width: 56rem) 56rem, 100vw"
                className={classes.image}
              />
              {slide.caption && <figcaption className={classes.caption}>{slide.caption}</figcaption>}
            </figure>
          </CarouselItem>
        ))}
      </CarouselContent>
      <CarouselPrevious aria-label={labels.previous} className="left-2 sm:-left-12" />
      <CarouselNext aria-label={labels.next} className="right-2 sm:-right-12" />
    </Carousel>
  );
}
