import {
  fileName,
  LIGHTBOX_ATTRIBUTE,
  LIGHTBOX_DIALOG_ATTRIBUTE,
  LIGHTBOX_ITEM_ATTRIBUTE,
  mediaKind,
  withBase,
} from "@goodfellow-cms/core";
import {
  classNameField,
  cx,
  mediaField,
  SiteImage,
  SiteLink,
  useParts,
  useSite,
  withLeadImage,
  withParts,
} from "@goodfellow-cms/react";
import type { ComponentConfig, Slot, SlotComponent } from "@puckeditor/core";
import type { CSSProperties } from "react";
import { type DocumentProps, documentAddress, documentHeight, isFramedDocument } from "./media-data.js";
import { options, yesNo } from "./options.js";
import { AUDIO_PARTS, DOCUMENT_PARTS, FILE_PARTS, GALLERY_PARTS, MEDIA_TEXT_PARTS } from "./parts.js";

export type { DocumentProps } from "./media-data.js";

/** What an empty media block shows in the editor, where something has to be chosen. Visitors see nothing. */
function EditorPlaceholder({ text, className }: { text: string; className?: string }) {
  return (
    <div
      className={`flex items-center justify-center rounded-md bg-muted p-4 text-sm text-muted-foreground ${className ?? ""}`}
    >
      {text}
    </div>
  );
}

export interface FileProps {
  /** The file's address, such as `/media/newsletter.pdf`. */
  file: string;
  /** What the link says; the file's name without it. */
  label: string;
  button: boolean;
  buttonLabel: string;
  className: string;
}

/** A link to a file, such as a PDF, with an optional download button, as WordPress's File block has. */
export const File: ComponentConfig<FileProps> = withParts(
  {
    label: "File",
    fields: {
      file: mediaField("File", "file"),
      label: { type: "text", label: "Link's text", contentEditable: true },
      button: { type: "radio", label: "Download button", options: yesNo },
      buttonLabel: { type: "text", label: "Button's text" },
      className: classNameField,
    },
    defaultProps: { file: "", label: "", button: true, buttonLabel: "Download", className: "" },
    render: ({ puck, ...props }) => <FileView {...props} isEditing={puck?.isEditing === true} />,
  },
  FILE_PARTS,
);

function FileView({ file, label, button, buttonLabel, className, isEditing }: FileProps & { isEditing: boolean }) {
  const part = useParts();
  if (!file) return isEditing ? <EditorPlaceholder text="Choose a file" className={className} /> : null;
  return (
    <div className={part("gf-file", "my-4 flex flex-wrap items-center gap-3", className)}>
      <SiteLink href={file} className={part("gf-file-link", "underline underline-offset-4")}>
        {label || fileName(file)}
      </SiteLink>
      {button && (
        <SiteLink
          href={file}
          download=""
          className={part(
            "gf-file-button",
            "inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:opacity-90",
          )}
        >
          {buttonLabel || "Download"}
        </SiteLink>
      )}
    </div>
  );
}

function DocumentView({
  file,
  title,
  height,
  linkLabel,
  className,
  isEditing,
}: DocumentProps & { isEditing: boolean }) {
  const { base, mediaStorage } = useSite();
  const part = useParts();
  const address = documentAddress(file);
  if (!address) {
    return isEditing ? (
      <EditorPlaceholder
        text={file ? "Choose a PDF: other files can only be linked, with the File block." : "Choose a PDF"}
        className={className}
      />
    ) : null;
  }
  const shown = withBase(address, base);
  const name = title || fileName(address);
  const framed = isFramedDocument(address, mediaStorage);
  return (
    <figure className={part("gf-document", "my-4", className)}>
      {!framed ? (
        isEditing && (
          <EditorPlaceholder
            text={`${name} is on another site, so the page links to it rather than showing it. Upload it to the media library to show it here.`}
            className="h-24"
          />
        )
      ) : isEditing ? (
        // The editor can't open the site's files in a frame; the page shows the document here.
        <EditorPlaceholder text={`${name}: shown here on the site`} className="h-40" />
      ) : (
        <iframe
          src={shown}
          title={name}
          loading="lazy"
          className={part("gf-document-frame", "block w-full rounded-md border border-border bg-muted")}
          style={{ height: documentHeight(height) }}
        />
      )}
      <figcaption className={part("gf-document-caption", "mt-2 text-sm")}>
        <SiteLink href={address} className={part("gf-document-link", "underline underline-offset-4")}>
          {linkLabel || "Open the document"}
        </SiteLink>
      </figcaption>
    </figure>
  );
}

/**
 * A PDF from the media library shown on the page, in the browser's own viewer,
 * with a link to open it, which phones' browsers need since they show only its
 * first page in a page.
 */
export const Document: ComponentConfig<DocumentProps> = withParts(
  {
    label: "Document viewer",
    fields: {
      file: mediaField("PDF", "file"),
      title: { type: "text", label: "What the document is, for screen readers" },
      height: { type: "number", label: "Height in pixels", min: 200, max: 2000 },
      linkLabel: { type: "text", label: "Link's text" },
      className: classNameField,
    },
    defaultProps: { file: "", title: "", height: 800, linkLabel: "Open the document", className: "" },
    render: ({ puck, ...props }) => <DocumentView {...props} isEditing={puck?.isEditing === true} />,
  },
  DOCUMENT_PARTS,
);

export interface AudioProps {
  /** An uploaded sound file's address, such as `/media/sermon.mp3`. */
  src: string;
  caption: string;
  loop: boolean;
  className: string;
}

function AudioView({ src, caption, loop, className, isEditing }: AudioProps & { isEditing: boolean }) {
  const { base } = useSite();
  const part = useParts();
  if (!src) return isEditing ? <EditorPlaceholder text="Choose a sound file" className={className} /> : null;
  return (
    <figure className={part("gf-audio", "my-4", className)}>
      {/* biome-ignore lint/a11y/useMediaCaption: a sound file's words go in its caption or the page around it */}
      <audio
        controls
        preload="metadata"
        loop={loop || undefined}
        src={withBase(src, base)}
        className={part("gf-audio-player", "w-full")}
      />
      {caption && (
        <figcaption className={part("gf-audio-caption", "mt-2 text-sm text-muted-foreground")}>{caption}</figcaption>
      )}
    </figure>
  );
}

/** An uploaded sound file, such as a sermon or a song, with the browser's own player. */
export const Audio: ComponentConfig<AudioProps> = withParts(
  {
    label: "Audio",
    fields: {
      src: mediaField("Sound file", "audio"),
      caption: { type: "text", label: "Caption" },
      loop: { type: "radio", label: "Play again when it ends", options: yesNo },
      className: classNameField,
    },
    defaultProps: { src: "", caption: "", loop: false, className: "" },
    render: ({ puck, ...props }) => <AudioView {...props} isEditing={puck?.isEditing === true} />,
  },
  AUDIO_PARTS,
);

type MediaPosition = "left" | "right";
type MediaWidth = "third" | "half" | "two-thirds";
type VerticalAlign = "top" | "center" | "bottom";

export interface MediaTextProps {
  /** A picture's or an uploaded video's address. */
  media: string;
  alt: string;
  position: MediaPosition;
  width: MediaWidth;
  align: VerticalAlign;
  rounded: boolean;
  content: Slot;
  className: string;
}

/** The columns' widths on wider screens, the picture's column first; on phones they stack, the picture on top. */
const mediaTextColumns: Record<MediaPosition, Record<MediaWidth, string>> = {
  left: {
    third: "md:grid-cols-[1fr_2fr]",
    half: "md:grid-cols-2",
    "two-thirds": "md:grid-cols-[2fr_1fr]",
  },
  right: {
    third: "md:grid-cols-[2fr_1fr]",
    half: "md:grid-cols-2",
    "two-thirds": "md:grid-cols-[1fr_2fr]",
  },
};

const verticalAlignClasses: Record<VerticalAlign, string> = {
  top: "items-start",
  center: "items-center",
  bottom: "items-end",
};

/** How wide the picture is in the window: its column's share of it, or all of it on phones. */
const mediaTextSizes: Record<MediaWidth, string> = {
  third: "(min-width: 48rem) 33vw, 100vw",
  half: "(min-width: 48rem) 50vw, 100vw",
  "two-thirds": "(min-width: 48rem) 67vw, 100vw",
};

function MediaTextView({
  media,
  alt,
  position = "left",
  width = "half",
  align = "center",
  rounded,
  content: Content,
  className,
  isEditing,
}: Omit<MediaTextProps, "content"> & { content: SlotComponent; isEditing: boolean }) {
  const { base, media: sizes } = useSite();
  const part = useParts();
  const defaultCorners = rounded ? "rounded-lg" : "";
  const chosenCorners = rounded ? "" : "rounded-none";
  const video = mediaKind(media) === "video";
  const size = video && sizes && Object.hasOwn(sizes, media) ? sizes[media] : undefined;
  const mediaClass = part(
    "gf-media-text-media",
    // A video keeps its space before it loads: its own shape's where the build knows it (`--gf-video-shape`), or a
    // wide one's until the browser does.
    ["w-full object-cover", defaultCorners, video && "[aspect-ratio:auto_var(--gf-video-shape,16/9)]"],
    chosenCorners,
    position === "right" && "md:order-last",
  );
  return (
    <div
      className={part(
        "gf-media-text",
        "grid grid-cols-1 gap-6 md:gap-10",
        media || isEditing ? mediaTextColumns[position][width] : undefined,
        verticalAlignClasses[align],
        className,
      )}
      style={size && ({ "--gf-video-shape": `${size.width}/${size.height}` } as CSSProperties)}
    >
      {!media ? (
        isEditing ? (
          <div
            className={part(
              "gf-media-text-media",
              ["aspect-video w-full bg-muted", defaultCorners],
              chosenCorners,
              position === "right" && "md:order-last",
            )}
          />
        ) : null
      ) : video ? (
        // biome-ignore lint/a11y/useMediaCaption: an uploaded video's captions are the Video block's to add
        <video controls preload="metadata" src={withBase(media, base)} className={mediaClass} />
      ) : (
        <SiteImage src={media} alt={alt} loading="lazy" sizes={mediaTextSizes[width]} className={mediaClass} />
      )}
      <Content className={part("gf-media-text-content", "flex flex-col gap-4")} />
    </div>
  );
}

/** A picture or video beside text and other blocks, as WordPress's Media & Text block has. */
export const MediaText: ComponentConfig<MediaTextProps> = withLeadImage(
  withParts(
    {
      label: "Media and text",
      fields: {
        media: mediaField("Picture or video", "file"),
        alt: { type: "text", label: "Description for screen readers" },
        position: { type: "radio", label: "Picture's side", options: options({ left: "Left", right: "Right" }) },
        width: {
          type: "select",
          label: "Picture's width",
          options: options({ third: "A third", half: "Half", "two-thirds": "Two thirds" }),
        },
        align: {
          type: "radio",
          label: "Line up the text with the picture's",
          options: options({ top: "Top", center: "Middle", bottom: "Bottom" }),
        },
        rounded: { type: "radio", label: "Rounded corners", options: yesNo },
        content: { type: "slot" },
        className: classNameField,
      },
      defaultProps: {
        media: "",
        alt: "",
        position: "left",
        width: "half",
        align: "center",
        rounded: true,
        content: [],
        className: "",
      },
      render: (props) => <MediaTextView {...props} isEditing={props.puck?.isEditing === true} />,
    },
    MEDIA_TEXT_PARTS,
  ),
  ({ media }) => (typeof media === "string" && mediaKind(media) === "image" ? media : undefined),
);

type GalleryColumns = "2" | "3" | "4";

export interface GalleryImage {
  src: string;
  alt: string;
  caption: string;
}

export interface GalleryProps {
  images: GalleryImage[];
  columns: GalleryColumns;
  /** Crops the pictures to squares, so the rows line up. */
  crop: boolean;
  rounded: boolean;
  caption: string;
  /** Opens a picture larger when it's clicked, with the Gallery's others a click or swipe away. Off where it's missing. */
  lightbox?: boolean;
  /** The lightbox's buttons, for screen readers. */
  closeLabel?: string;
  previousLabel?: string;
  nextLabel?: string;
  /** A picture's link's name where it has no description, with `{n}` and `{total}`. */
  openLabel?: string;
  className: string;
}

const galleryColumns: Record<GalleryColumns, string> = {
  "2": "grid-cols-2",
  "3": "grid-cols-2 md:grid-cols-3",
  "4": "grid-cols-2 md:grid-cols-4",
};

/** How wide a picture is in the window, for each number of columns, as `galleryColumns` lays them out. */
const gallerySizes: Record<GalleryColumns, string> = {
  "2": "50vw",
  "3": "(min-width: 48rem) 33vw, 50vw",
  "4": "(min-width: 48rem) 25vw, 50vw",
};

/** Pictures in a grid, each with an optional caption, as WordPress's Gallery block shows them. */
export const Gallery: ComponentConfig<GalleryProps> = withParts(
  {
    label: "Gallery",
    fields: {
      images: {
        type: "array",
        label: "Pictures",
        arrayFields: {
          src: mediaField("Picture"),
          alt: { type: "text", label: "Description for screen readers" },
          caption: { type: "text", label: "Caption" },
        },
        defaultItemProps: { src: "", alt: "", caption: "" },
        getItemSummary: (item) => item.caption || item.alt || (item.src ? fileName(item.src) : "Picture"),
      },
      columns: { type: "radio", label: "Columns", options: options({ "2": "2", "3": "3", "4": "4" }) },
      crop: { type: "radio", label: "Crop to squares", options: yesNo },
      rounded: { type: "radio", label: "Rounded corners", options: yesNo },
      caption: { type: "text", label: "Gallery's caption" },
      // Galleries from before the lightbox have none, so pages leave it off for them.
      lightbox: {
        type: "radio",
        label: "Open pictures larger when clicked",
        options: yesNo,
        metadata: { noDefault: true },
      },
      className: classNameField,
    },
    defaultProps: {
      images: [],
      columns: "3",
      crop: true,
      rounded: true,
      caption: "",
      lightbox: true,
      closeLabel: "Close",
      previousLabel: "Previous picture",
      nextLabel: "Next picture",
      openLabel: "Open image {n} of {total}",
      className: "",
    },
    // The lightbox's buttons' words, which editors can translate, only where it's on.
    resolveFields: (data, { fields }) => {
      if (data.props.lightbox !== true) return fields;
      const { className, ...rest } = fields;
      return {
        ...rest,
        closeLabel: { type: "text", label: "Close button's name, for screen readers" },
        previousLabel: { type: "text", label: "Previous button's name, for screen readers" },
        nextLabel: { type: "text", label: "Next button's name, for screen readers" },
        openLabel: {
          type: "text",
          label: "A picture's link's name when it has no description ({n} and {total} are its place)",
        },
        className,
      } as typeof fields;
    },
    render: ({ puck, ...props }) => <GalleryView {...props} isEditing={puck?.isEditing === true} />,
  },
  GALLERY_PARTS,
);

function GalleryView({
  images,
  columns = "3",
  crop,
  rounded,
  caption,
  lightbox,
  closeLabel = "Close",
  previousLabel = "Previous picture",
  nextLabel = "Next picture",
  openLabel = "Open image {n} of {total}",
  className,
  isEditing,
}: GalleryProps & { isEditing: boolean }) {
  const part = useParts();
  const { descriptions } = useSite();
  const shown = (images ?? []).filter((image) => image.src);
  if (shown.length === 0) {
    return isEditing ? <EditorPlaceholder text="Add pictures to the gallery" className={className} /> : null;
  }
  const defaultCorners = rounded ? "rounded-lg" : "";
  const chosenCorners = rounded ? "" : "rounded-none";
  const larger = lightbox === true;
  const button = part(
    "gf-gallery-lightbox-button",
    "flex size-10 shrink-0 items-center justify-center rounded-full bg-background/90 text-xl text-foreground transition hover:bg-background",
  );
  return (
    <figure className={part("gf-gallery", "my-6", className)} {...(larger && { [LIGHTBOX_ATTRIBUTE]: "" })}>
      <ul className={part("gf-gallery-items", "grid gap-4", galleryColumns[columns])}>
        {shown.map((image, index) => {
          const picture = (
            <SiteImage
              src={image.src}
              alt={image.alt}
              loading="lazy"
              sizes={gallerySizes[columns]}
              className={part(
                "gf-gallery-picture",
                ["w-full", defaultCorners],
                crop ? "aspect-square object-cover" : "",
                chosenCorners,
              )}
            />
          );
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: the same picture can be shown twice
            <li key={`${image.src}-${index}`} className={part("gf-gallery-item")}>
              <figure>
                {/* Larger, each picture is a link to its file, which opens without JavaScript too. */}
                {larger ? (
                  <SiteLink
                    href={image.src}
                    className="block"
                    // A picture with no description, its own or the media library's, leaves its link with no name,
                    // so it says which one it opens.
                    aria-label={
                      image.alt || (descriptions && Object.hasOwn(descriptions, image.src) && descriptions[image.src])
                        ? undefined
                        : openLabel.replace("{n}", String(index + 1)).replace("{total}", String(shown.length))
                    }
                    {...{ [LIGHTBOX_ITEM_ATTRIBUTE]: "" }}
                  >
                    {picture}
                  </SiteLink>
                ) : (
                  picture
                )}
                {image.caption && (
                  <figcaption className={part("gf-gallery-item-caption", "mt-1 text-sm text-muted-foreground")}>
                    {image.caption}
                  </figcaption>
                )}
              </figure>
            </li>
          );
        })}
      </ul>
      {caption && (
        <figcaption className={part("gf-gallery-caption", "mt-3 text-center text-sm text-muted-foreground")}>
          {caption}
        </figcaption>
      )}
      {larger && !isEditing && (
        // Filled in and opened by `lightboxScript()`, which changes what's in it, so React leaves that alone.
        <dialog
          // Named after the picture it shows, which the script sets.
          aria-label={caption || undefined}
          className={part(
            "gf-gallery-lightbox",
            // Sideways swipes are the script's; the browser keeps pinching to zoom.
            "m-auto max-h-none max-w-none touch-pan-y touch-pinch-zoom bg-transparent p-4 backdrop:bg-black/85 open:flex open:items-center open:gap-2",
          )}
          {...{ [LIGHTBOX_DIALOG_ATTRIBUTE]: "" }}
        >
          <button
            type="button"
            aria-label={previousLabel}
            className={button}
            data-gf-lightbox-previous=""
            suppressHydrationWarning
          >
            <span aria-hidden="true">‹</span>
          </button>
          <figure className="m-0 flex flex-col items-center">
            {/* The picture's address and description come from the picture clicked, already with the site's base. */}
            {/* biome-ignore lint/a11y/useAltText: its description is the picture's, which the script gives it */}
            <img
              aria-hidden="true"
              className={part(
                "gf-gallery-lightbox-picture",
                "h-[calc(100dvh-7rem)] w-[calc(100vw-8rem)] object-scale-down",
              )}
              data-gf-lightbox-image=""
              suppressHydrationWarning
            />
            <figcaption
              className={part("gf-gallery-lightbox-caption", "mt-2 text-center text-sm text-white")}
              data-gf-lightbox-caption=""
              hidden
              suppressHydrationWarning
            />
          </figure>
          <button
            type="button"
            aria-label={nextLabel}
            className={button}
            data-gf-lightbox-next=""
            suppressHydrationWarning
          >
            <span aria-hidden="true">›</span>
          </button>
          <button
            type="button"
            aria-label={closeLabel}
            className={cx(button, "fixed top-4 right-4")}
            data-gf-lightbox-close=""
          >
            <span aria-hidden="true">×</span>
          </button>
        </dialog>
      )}
    </figure>
  );
}
