import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { processMediaImage } from "../lib/media-image-processing.ts";
import { CLIENT_MEDIA_MAX_SOURCE_BYTES, validateMediaImageSource } from "../lib/client-media-image.ts";

async function solid(width, height, channels = 4) {
  return sharp({
    create: {
      width,
      height,
      channels,
      background: channels === 4 ? { r: 35, g: 92, b: 145, alpha: 0.8 } : { r: 35, g: 92, b: 145 },
    },
  });
}

test("Sharp decodes real JPEG, PNG, and WebP inputs", async () => {
  const encoders = [
    ["jpeg", async () => (await solid(160, 90, 3)).jpeg({ quality: 90 }).toBuffer()],
    ["png", async () => (await solid(160, 90)).png().toBuffer()],
    ["webp", async () => (await solid(160, 90)).webp({ quality: 90 }).toBuffer()],
  ];
  for (const [format, encode] of encoders) {
    const input = await encode();
    const metadata = await sharp(input, { failOn: "error" }).metadata();
    assert.equal(metadata.format, format);
    assert.equal(metadata.width, 160);
    assert.equal(metadata.height, 90);
  }
});

test("browser preflight accepts real JPEG, PNG and all WebP header variants", async () => {
  const cases = [
    ["image/jpeg", await (await solid(90, 160, 3)).jpeg({ progressive: true }).toBuffer()],
    ["image/png", await (await solid(90, 160)).png().toBuffer()],
    ["image/webp", await (await solid(90, 160, 3)).webp().toBuffer()],
    ["image/webp", await (await solid(90, 160)).webp().toBuffer()],
    ["image/webp", await (await solid(90, 160)).webp({ lossless: true }).toBuffer()],
  ];
  for (const [type, bytes] of cases) {
    await validateMediaImageSource(new Blob([bytes], { type }));
  }
});

test("browser preflight rejects oversized, mislabeled, truncated and unreadable inputs", async () => {
  const bytes = await (await solid(90, 160)).png().toBuffer();
  await assert.rejects(() => validateMediaImageSource(new Blob([bytes], { type: "image/jpeg" })), /dimensions/);
  await assert.rejects(() => validateMediaImageSource(new Blob([bytes.subarray(0, 20)], { type: "image/png" })), /dimensions/);
  await assert.rejects(() => validateMediaImageSource(new Blob([], { type: "image/png" })), /empty/);
  await assert.rejects(() => validateMediaImageSource(new Blob([bytes], { type: "image/heic" })), /HEIC/);
  const tooLarge = { type: "image/png", size: CLIENT_MEDIA_MAX_SOURCE_BYTES + 1, slice: () => assert.fail("Must reject before reading") };
  await assert.rejects(() => validateMediaImageSource(tooLarge), /30 MB/);
  bytes.writeUInt32BE(8000, 16);
  bytes.writeUInt32BE(8000, 20);
  await assert.rejects(() => validateMediaImageSource(new Blob([bytes], { type: "image/png" })), /50 megapixels/);
  bytes.writeUInt32BE(12001, 16);
  bytes.writeUInt32BE(100, 20);
  await assert.rejects(() => validateMediaImageSource(new Blob([bytes], { type: "image/png" })), /12,000 pixels/);
});

test("production processing converts to WebP, preserves aspect ratio, resizes, and does not upscale", async () => {
  const large = await (await solid(2400, 1200, 3)).jpeg({ quality: 90 }).toBuffer();
  const resized = await processMediaImage(large, 2000);
  const resizedMetadata = await sharp(resized.data).metadata();
  assert.equal(resizedMetadata.format, "webp");
  assert.equal(resizedMetadata.width, 2000);
  assert.equal(resizedMetadata.height, 1000);

  const small = await (await solid(640, 320)).png().toBuffer();
  const unchanged = await processMediaImage(small, 2000);
  const unchangedMetadata = await sharp(unchanged.data).metadata();
  assert.equal(unchangedMetadata.width, 640);
  assert.equal(unchangedMetadata.height, 320);
});

test("production processing applies EXIF orientation and removes metadata", async () => {
  const oriented = await (await solid(80, 40, 3))
    .jpeg({ quality: 90 })
    .withMetadata({ orientation: 6, density: 300 })
    .toBuffer();
  assert.equal((await sharp(oriented).metadata()).orientation, 6);

  const output = await processMediaImage(oriented, 2000);
  const metadata = await sharp(output.data).metadata();
  assert.equal(metadata.width, 40);
  assert.equal(metadata.height, 80);
  assert.equal(metadata.orientation, undefined);
  assert.equal(metadata.exif, undefined);
  assert.equal(metadata.icc, undefined);
  assert.equal(metadata.xmp, undefined);
});

test("production processing enforces decoded pixel limits", async () => {
  const input = await (await solid(101, 100)).png().toBuffer();
  await assert.rejects(() => processMediaImage(input, 2000, 10_000));
});

test("production processing rejects invalid image data", async () => {
  await assert.rejects(() => processMediaImage(Buffer.from("not-an-image"), 2000));
});
