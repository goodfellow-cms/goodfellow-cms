import type { ImageSize } from "./image-size.js";

/** Reads up to `length` bytes of a file from `start`: fewer at its end, and none past it. */
export type ReadBytes = (start: number, length: number) => Promise<Uint8Array>;

/** The most boxes or elements read before giving up, far more than a video's size takes to find. */
const MOST_READ = 500;

/** How much of a WebM file is read: its tracks come before its pictures and sound. */
const WEBM_HEADER_BYTES = 64 * 1024;

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function shown(width: number, height: number): ImageSize | undefined {
  const size = { width: Math.round(width), height: Math.round(height) };
  return size.width > 0 && size.height > 0 ? size : undefined;
}

/**
 * The size an MP4's track header (`tkhd`) gives its video, from after the
 * box's own header, turned as phones say to turn what they record on their
 * side. A track of sound has none.
 */
function trackSize(header: Uint8Array): ImageSize | undefined {
  // Version 1 writes its dates and length in 64 bits rather than 32.
  const matrix = header[0] === 1 ? 52 : 40;
  if (header.length < matrix + 44) return undefined;
  const data = view(header);
  // Lengths are in 65536ths of a pixel.
  const size = shown(data.getUint32(matrix + 36) / 65536, data.getUint32(matrix + 40) / 65536);
  const turned = data.getInt32(matrix) === 0 && data.getInt32(matrix + 4) !== 0;
  return size && turned ? { width: size.height, height: size.width } : size;
}

/** An MP4 or QuickTime file's boxes, one inside another: its movie (`moov`) can come before or after its pictures. */
async function mp4Size(read: ReadBytes): Promise<ImageSize | undefined> {
  let left = MOST_READ;
  async function find(start: number, end: number, inside: "file" | "moov" | "trak"): Promise<ImageSize | undefined> {
    let at = start;
    while (at + 8 <= end && left > 0) {
      left -= 1;
      const header = await read(at, 16);
      if (header.length < 8) return undefined;
      const data = view(header);
      const type = String.fromCharCode(...header.subarray(4, 8));
      let length = data.getUint32(0);
      let start = 8;
      if (length === 1) {
        if (header.length < 16) return undefined;
        length = Number(data.getBigUint64(8));
        start = 16;
      }
      // 0 is a last box, which goes to the end.
      const next = length === 0 ? end : at + length;
      if (next < at + start) return undefined;
      const last = Math.min(next, end);
      // Cut short by what it's in, before its own header ends.
      if (last < at + start) return undefined;
      if (inside === "file" && type === "moov") return find(at + start, last, "moov");
      if (inside === "moov" && type === "trak") {
        const size = await find(at + start, last, "trak");
        if (size) return size;
      }
      if (inside === "trak" && type === "tkhd")
        return trackSize(await read(at + start, Math.min(96, last - at - start)));
      at = next;
    }
    return undefined;
  }
  return find(0, Number.POSITIVE_INFINITY, "file");
}

/** WebM's elements on the way to a video track's size, and the ones that give it. */
const WEBM = {
  segment: 0x18538067,
  tracks: 0x1654ae6b,
  track: 0xae,
  video: 0xe0,
  width: 0xb0,
  height: 0xba,
  shownWidth: 0x54b0,
  shownHeight: 0x54ba,
  /** Its shown size's unit: pixels where it's missing or 0, and otherwise one that only says its shape. */
  shownUnit: 0x54b2,
} as const;

const WEBM_PARENTS: ReadonlySet<number> = new Set([WEBM.segment, WEBM.tracks, WEBM.track, WEBM.video]);

function webmSize(bytes: Uint8Array): ImageSize | undefined {
  let left = MOST_READ;
  /** A number written in as many bytes as its first says, whose marker an element's name keeps and a length drops. */
  const number = (at: number, name: boolean): { value: number; next: number } | undefined => {
    const first = bytes[at];
    if (!first) return undefined;
    const length = Math.clz32(first) - 23;
    if (at + length > bytes.length) return undefined;
    let value = name ? first : first & ((1 << (8 - length)) - 1);
    // All ones is an unknown length, as a recording still being written has.
    let unknown = value === (1 << (8 - length)) - 1;
    for (let index = 1; index < length; index += 1) {
      const byte = bytes[at + index] ?? 0;
      value = value * 256 + byte;
      unknown &&= byte === 0xff;
    }
    return { value: unknown && !name ? Number.POSITIVE_INFINITY : value, next: at + length };
  };
  function find(start: number, end: number, found: Map<number, number>): ImageSize | undefined {
    let at = start;
    while (at < end && left > 0) {
      left -= 1;
      const name = number(at, true);
      const length = name && number(name.next, false);
      if (!name || !length) return undefined;
      const next = Math.min(length.next + length.value, end);
      if (WEBM_PARENTS.has(name.value)) {
        const inner = new Map<number, number>();
        const size = find(length.next, next, inner);
        if (size) return size;
        if (name.value === WEBM.video) {
          const width = inner.get(WEBM.width);
          const height = inner.get(WEBM.height);
          const shownWidth = inner.get(WEBM.shownWidth);
          const shownHeight = inner.get(WEBM.shownHeight);
          if (!width || !height) return undefined;
          if (inner.get(WEBM.shownUnit)) {
            // Centimeters, inches, or a ratio, such as 16 by 9.
            return shownWidth && shownHeight ? shown(width, (width * shownHeight) / shownWidth) : shown(width, height);
          }
          return shown(shownWidth || width, shownHeight || height);
        }
      } else if (length.value <= 4) {
        let value = 0;
        for (let index = length.next; index < next; index += 1) value = value * 256 + (bytes[index] ?? 0);
        found.set(name.value, value);
      }
      at = next;
    }
    return undefined;
  }
  return find(0, bytes.length, new Map());
}

/**
 * A video's size in pixels as it's shown, from an MP4, QuickTime, or WebM
 * file, so a page can keep its space before it loads, or `undefined` where
 * the file doesn't say. Reads only the parts of the file that lead to it,
 * since videos are large.
 */
export async function videoSize(read: ReadBytes): Promise<ImageSize | undefined> {
  const start = await read(0, 8);
  if (start.length < 8) return undefined;
  if (view(start).getUint32(0) === 0x1a45dfa3) return webmSize(await read(0, WEBM_HEADER_BYTES));
  return mp4Size(read);
}
