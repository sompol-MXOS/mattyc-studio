export const CLIENT_MEDIA_MAX_LONG_EDGE = 2000;
export const CLIENT_MEDIA_TARGET_BYTES = 3 * 1024 * 1024;
export const CLIENT_MEDIA_INITIAL_WEBP_QUALITY = 0.85;
export const CLIENT_MEDIA_MAX_SOURCE_BYTES = 30 * 1024 * 1024;
const MAX_SOURCE_PIXELS = 50_000_000;
const MAX_SOURCE_EDGE = 12_000;

const supportedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

// Read image headers without handing unchecked dimensions to the browser decoder.
function readDimensions(header: DataView, type: string): [number, number] | undefined {
  const length = header.byteLength;
  const byte = (offset: number) => header.getUint8(offset);
  if (type === "image/png" && length >= 24 &&
      header.getUint32(0) === 0x89504e47 && header.getUint32(4) === 0x0d0a1a0a &&
      header.getUint32(8) === 13 && header.getUint32(12) === 0x49484452) {
    return [header.getUint32(16), header.getUint32(20)];
  }
  if (type === "image/webp" && length >= 30 && header.getUint32(0) === 0x52494646 &&
      header.getUint32(8) === 0x57454250) {
    const chunk = header.getUint32(12);
    if (chunk === 0x56503858 && header.getUint32(16, true) >= 10) {
      const uint24 = (offset: number) => byte(offset) + (byte(offset + 1) << 8) + (byte(offset + 2) << 16);
      return [1 + uint24(24), 1 + uint24(27)];
    }
    if (chunk === 0x56503820 && header.getUint32(16, true) >= 10 &&
        byte(23) === 0x9d && byte(24) === 1 && byte(25) === 0x2a) {
      return [header.getUint16(26, true) & 0x3fff, header.getUint16(28, true) & 0x3fff];
    }
    if (chunk === 0x5650384c && header.getUint32(16, true) >= 5 && byte(20) === 0x2f) {
      const packed = header.getUint32(21, true);
      return [1 + (packed & 0x3fff), 1 + ((packed >>> 14) & 0x3fff)];
    }
  }
  if (type !== "image/jpeg" || length < 4 || header.getUint16(0) !== 0xffd8) return;
  let offset = 2;
  while (offset + 3 < length && byte(offset++) === 0xff) {
    while (offset < length && byte(offset) === 0xff) offset++;
    if (offset + 2 >= length) return;
    const marker = byte(offset++);
    if (marker === 0xda || marker === 0xd9) return;
    const segmentLength = header.getUint16(offset);
    if (segmentLength < 2 || offset + segmentLength > length) return;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && segmentLength >= 8) {
      return [header.getUint16(offset + 5), header.getUint16(offset + 3)];
    }
    offset += segmentLength;
  }
}

export async function validateMediaImageSource(file: Blob) {
  if (!supportedTypes.has(file.type)) {
    throw new Error("Choose a JPEG, PNG, or WebP image. HEIC and other formats are not supported.");
  }
  if (!file.size) throw new Error("The selected image is empty.");
  if (file.size > CLIENT_MEDIA_MAX_SOURCE_BYTES) {
    throw new Error("This photo exceeds 30 MB. Export a smaller copy and try again.");
  }
  const headerSize = file.type === "image/jpeg" ? 1024 * 1024 : 30;
  const header = new DataView(await file.slice(0, headerSize).arrayBuffer());
  const dimensions = readDimensions(header, file.type);
  if (!dimensions || !dimensions[0] || !dimensions[1]) {
    throw new Error("This photo’s dimensions could not be read. Re-export it as a JPEG, PNG, or WebP and try again.");
  }
  const [width, height] = dimensions;
  if (Math.max(width, height) > MAX_SOURCE_EDGE || width * height > MAX_SOURCE_PIXELS) {
    throw new Error("This photo is too large to process. Resize it below 50 megapixels and to 12,000 pixels or less per side.");
  }
}

type DecodedImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
};

export type PreparedMediaImage = {
  file: File;
  originalBytes: number;
  optimizedBytes: number;
  width: number;
  height: number;
  outputType: string;
};

function extensionFor(type: string) {
  if (type === "image/webp") return "webp";
  if (type === "image/png") return "png";
  return "jpg";
}

function outputName(name: string, type: string) {
  const stem = name.replace(/\.[^.]+$/, "") || "image";
  return `${stem}.${extensionFor(type)}`;
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("The browser could not encode this image.")), type, quality);
  });
}

async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // Fall through to the HTML image decoder for browsers with partial ImageBitmap support.
    }
  }

  const url = URL.createObjectURL(file);
  const image = new Image();
  image.decoding = "async";
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("The selected file is not a readable JPEG, PNG, or WebP image."));
      image.src = url;
    });
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function render(source: CanvasImageSource, width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: true });
  if (!context) throw new Error("Browser image preparation is unavailable.");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, width, height);
  return canvas;
}

export function formatMediaFileSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function prepareMediaImage(
  file: File,
  onProgress: (value: number) => void = () => undefined,
): Promise<PreparedMediaImage> {
  await validateMediaImageSource(file);

  onProgress(5);
  const decoded = await decodeImage(file);
  try {
    if (!decoded.width || !decoded.height) throw new Error("The selected image has invalid dimensions.");
    const initialScale = Math.min(1, CLIENT_MEDIA_MAX_LONG_EDGE / Math.max(decoded.width, decoded.height));
    let width = Math.max(1, Math.round(decoded.width * initialScale));
    let height = Math.max(1, Math.round(decoded.height * initialScale));
    let quality = CLIENT_MEDIA_INITIAL_WEBP_QUALITY;
    let preferredType = "image/webp";

    onProgress(25);
    for (let attempt = 0; attempt < 12; attempt++) {
      const canvas = render(decoded.source, width, height);
      let blob = await canvasBlob(canvas, preferredType, quality);
      if (preferredType === "image/webp" && blob.type !== "image/webp") {
        preferredType = file.type === "image/webp" ? "image/png" : file.type;
        blob = await canvasBlob(canvas, preferredType, preferredType === "image/png" ? undefined : quality);
      }
      onProgress(Math.min(90, 35 + attempt * 7));

      if (blob.size <= CLIENT_MEDIA_TARGET_BYTES) {
        const prepared = new File([blob], outputName(file.name, blob.type), { type: blob.type, lastModified: Date.now() });
        onProgress(100);
        return {
          file: prepared,
          originalBytes: file.size,
          optimizedBytes: blob.size,
          width,
          height,
          outputType: blob.type,
        };
      }

      if (preferredType !== "image/png" && quality > 0.64) {
        quality = Math.max(0.64, quality - 0.07);
      } else {
        const shrink = Math.min(0.88, Math.sqrt(CLIENT_MEDIA_TARGET_BYTES / blob.size) * 0.96);
        width = Math.max(1, Math.floor(width * shrink));
        height = Math.max(1, Math.floor(height * shrink));
        quality = 0.82;
      }
    }
    throw new Error("This photograph could not be reduced below 3 MB without excessive quality loss.");
  } finally {
    decoded.close();
  }
}
