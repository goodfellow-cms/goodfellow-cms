import { type ImageResizer, type SharpModule, sharpImageResizer } from "@goodfellow-cms/core/node";

/**
 * Makes the media library's smaller copies with sharp (`sharpImageResizer()`),
 * or `undefined` where sharp can't load on this computer, which leaves the
 * copies as the photos are.
 */
export async function sharpResizer(): Promise<{ resize: ImageResizer; key: string } | undefined> {
  try {
    const { default: sharp } = await import("sharp");
    return sharpImageResizer(sharp as unknown as SharpModule);
  } catch {
    return undefined;
  }
}
