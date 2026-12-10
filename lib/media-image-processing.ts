import sharp, { type OutputInfo } from "sharp";

export const MEDIA_IMAGE_MAX_DECODED_PIXELS = 40_000_000;

export async function processMediaImage(
  bytes: Buffer,
  longEdge: number,
  limitInputPixels = MEDIA_IMAGE_MAX_DECODED_PIXELS,
): Promise<{ data: Buffer; info: OutputInfo }> {
  return sharp(bytes, { failOn: "error", limitInputPixels })
    .rotate()
    .resize({ width: longEdge, height: longEdge, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 84, effort: 4 })
    .toBuffer({ resolveWithObject: true });
}
