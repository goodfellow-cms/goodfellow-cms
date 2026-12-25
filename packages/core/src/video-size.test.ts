import { describe, expect, it } from "vitest";
import { videoSize } from "./video-size.js";

const text = (value: string) => [...value].map((char) => char.charCodeAt(0));
const u32 = (value: number) => [24, 16, 8, 0].map((shift) => (value >>> shift) & 0xff);
const zeros = (count: number) => Array<number>(count).fill(0);

/** An MP4 box: its length, its type, and what's in it. */
const box = (type: string, ...content: number[][]) => {
  const inside = content.flat();
  return [...u32(inside.length + 8), ...text(type), ...inside];
};

/** A track header of `version` 0 or 1, with a matrix that shows it as it is, or turned a quarter. */
const track = (width: number, height: number, { version = 0, turned = false } = {}) => {
  const one = 0x10000;
  const matrix = turned ? [0, one, 0, -one, 0, 0, 0, 0, 0x40000000] : [one, 0, 0, 0, one, 0, 0, 0, 0x40000000];
  const dates = zeros(version === 1 ? 32 : 20);
  const sizes = [...u32(width * one), ...u32(height * one)];
  return box("trak", box("tkhd", [version, 0, 0, 7], dates, zeros(16), matrix.flatMap(u32), sizes));
};

/** Reads a made-up file, counting how much of it was read. */
function file(...parts: number[][]) {
  const bytes = Uint8Array.from(parts.flat());
  const read = { total: 0 };
  return {
    read,
    size: () =>
      videoSize(async (start, length) => {
        // As a buffer of that many bytes would be.
        if (length < 0) throw new RangeError("Invalid typed array length");
        const found = bytes.subarray(start, start + length);
        read.total += found.length;
        return found;
      }),
  };
}

/** A WebM element: its name, its length, and what's in it. */
const element = (name: number[], ...content: number[][]) => {
  const inside = content.flat();
  return [...name, 0x40 | (inside.length >> 8), inside.length & 0xff, ...inside];
};
const EBML = element([0x1a, 0x45, 0xdf, 0xa3], element([0x42, 0x82], text("webm")));
const video = (...content: number[][]) =>
  element([0x16, 0x54, 0xae, 0x6b], element([0xae], element([0x86], text("V_VP9")), element([0xe0], ...content)));

describe("videoSize", () => {
  it("reads an MP4's size from its picture's track, before or after its pictures and sound", async () => {
    const start = box("ftyp", text("isom"));
    const pictures = box("mdat", zeros(100_000));
    const movie = box("moov", box("mvhd", zeros(100)), track(0, 0), track(1920, 1080));
    expect(await file(start, movie, pictures).size()).toEqual({ width: 1920, height: 1080 });
    const last = file(start, pictures, movie);
    expect(await last.size()).toEqual({ width: 1920, height: 1080 });
    // Videos are large, so what's between is stepped over.
    expect(last.read.total).toBeLessThan(1000);
  });

  it("turns a video a phone recorded on its side", async () => {
    const movie = (options: object) => box("moov", track(1920, 1080, { turned: true, ...options }));
    expect(await file(box("ftyp"), movie({})).size()).toEqual({ width: 1080, height: 1920 });
    expect(await file(box("ftyp"), movie({ version: 1 })).size()).toEqual({ width: 1080, height: 1920 });
  });

  it("reads a WebM's size, as it's shown where that isn't its pictures' own", async () => {
    const pixels = [element([0xb0], [0x02, 0x80]), element([0xba], [0x01, 0xe0])];
    const segment = (...content: number[][]) => element([0x18, 0x53, 0x80, 0x67], ...content);
    expect(await file(EBML, segment(video(...pixels))).size()).toEqual({ width: 640, height: 480 });
    const shown = [...pixels, element([0x54, 0xb0], [0x03, 0x55]), element([0x54, 0xba], [0x01, 0xe0])];
    expect(await file(EBML, segment(video(...shown))).size()).toEqual({ width: 853, height: 480 });
    // A shape rather than a size, such as 16 to 9.
    const shape = [...pixels, element([0x54, 0xb0], [16]), element([0x54, 0xba], [9]), element([0x54, 0xb2], [3])];
    expect(await file(EBML, segment(video(...shape))).size()).toEqual({ width: 640, height: 360 });
    const unit = element([0x54, 0xb2], [3]);
    expect(await file(EBML, segment(video(...pixels, unit))).size()).toEqual({ width: 640, height: 480 });
    // One whose length wasn't known as it was written.
    const open = [0x18, 0x53, 0x80, 0x67, 0x01, ...Array<number>(7).fill(0xff), ...video(...pixels)];
    expect(await file(EBML, open).size()).toEqual({ width: 640, height: 480 });
  });

  it("gives up on a file that isn't a video, is cut short, or never ends", async () => {
    expect(await file(text("not a video")).size()).toBeUndefined();
    expect(await file([]).size()).toBeUndefined();
    expect(await file(box("moov", track(1920, 1080)).slice(0, 60)).size()).toBeUndefined();
    expect(await file(EBML).size()).toBeUndefined();
    // A box cut short by the one it's in, in the middle of its own long header.
    const long = [...u32(1), ...text("tkhd"), ...u32(0), ...u32(200)];
    const cut = box("moov", [...u32(20), ...text("trak"), ...long.slice(0, 12)], long.slice(12), zeros(100));
    expect(await file(box("ftyp"), cut).size()).toBeUndefined();
    // Boxes that say they're shorter than their own headers would be read forever.
    expect(await file([...u32(4), ...text("free"), ...zeros(100)]).size()).toBeUndefined();
    expect(await videoSize(async () => Uint8Array.from([...u32(8), ...text("free"), ...zeros(8)]))).toBeUndefined();
  });
});
