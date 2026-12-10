import {
  mediaCategories,
  mediaLinkPlatforms,
  mediaTypes,
  type MediaCategory,
  type MediaType,
} from "./media-types.ts";

export const MEDIA_IMAGE_MAX_BYTES = 3 * 1024 * 1024;
export const MEDIA_IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const extensionByMimeType = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

export function mediaSlugify(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

export function isConflictingSlug(existingId: string | null | undefined, currentId?: string) {
  return Boolean(existingId && existingId !== currentId);
}

export function isPublicMediaState(entry: { is_published: boolean; is_archived: boolean }) {
  return entry.is_published && !entry.is_archived;
}

function text(input: Record<string, unknown>, key: string, max = 10000) {
  const value = input[key];
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function optionalText(input: Record<string, unknown>, key: string, max?: number) {
  return text(input, key, max) || null;
}

export function isMediaCategory(value: unknown): value is MediaCategory {
  return typeof value === "string" && mediaCategories.some((item) => item.id === value);
}

export function isMediaType(value: unknown): value is MediaType {
  return typeof value === "string" && mediaTypes.includes(value as MediaType);
}

export function validateSafeUrl(value: string | null, label: string, errors: string[]) {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      errors.push(`${label} must use http or https.`);
    }
  } catch {
    errors.push(`${label} must be a valid URL.`);
  }
}

export function extractYouTubeId(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    let id = "";
    if (host === "youtu.be") id = url.pathname.split("/").filter(Boolean)[0] ?? "";
    if (host === "youtube.com" || host === "m.youtube.com") {
      if (url.pathname === "/watch") id = url.searchParams.get("v") ?? "";
      else if (/^\/(shorts|embed)\//.test(url.pathname)) id = url.pathname.split("/")[2] ?? "";
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function isYouTubeShort(value: string | null) {
  if (!value) return false;
  try {
    return new URL(value).pathname.startsWith("/shorts/");
  } catch {
    return false;
  }
}

export function isTikTokLink(value: string | null) {
  if (!value) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") &&
      (url.hostname === "tiktok.com" || url.hostname.endsWith(".tiktok.com"));
  } catch {
    return false;
  }
}

export function validateMediaEntry(
  input: Record<string, unknown>,
  options: { publishing?: boolean; galleryCount?: number; linkCount?: number } = {},
) {
  const errors: string[] = [];
  const title = text(input, "title", 180);
  const slug = text(input, "slug", 120) || mediaSlugify(title);
  const category = input.category;
  const mediaType = input.media_type;
  const isArchived = input.is_archived === true;
  const isPublished = !isArchived && (options.publishing || input.is_published === true);
  const isFeatured = !isArchived && input.is_featured === true;
  const coverStoragePath = optionalText(input, "cover_storage_path", 500);
  const coverImageUrl = optionalText(input, "cover_image_url", 1000);
  const youtubeUrl = optionalText(input, "youtube_url", 1000);
  const externalUrl = optionalText(input, "external_url", 1000);
  const eventDate = optionalText(input, "event_date", 10);
  const rawOrder = input.display_order;
  const displayOrder = rawOrder === "" || rawOrder === null || rawOrder === undefined
    ? null
    : Number(rawOrder);

  if (!title) errors.push("Title is required.");
  if (!slugPattern.test(slug)) errors.push("Slug must use lowercase letters, numbers, and hyphens only.");
  if (!isMediaCategory(category)) errors.push("Category is invalid.");
  if (!isMediaType(mediaType)) errors.push("Media type is invalid.");
  if (eventDate && !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) errors.push("Event date must use YYYY-MM-DD.");
  if (displayOrder !== null && (!Number.isInteger(displayOrder) || displayOrder < 0)) {
    errors.push("Display order must be a non-negative integer.");
  }
  validateSafeUrl(externalUrl, "External URL", errors);
  if (youtubeUrl && !extractYouTubeId(youtubeUrl)) errors.push("YouTube URL is not a supported YouTube link.");
  if (coverStoragePath && !isSafeMediaStoragePath(coverStoragePath)) errors.push("Cover storage path is invalid.");
  if (coverImageUrl && !coverImageUrl.startsWith("/api/media/image/")) {
    errors.push("Cover image URL must use the protected media image route.");
  }

  if (isPublished) {
    if (!coverStoragePath) errors.push("A cover image is required before publishing.");
    const meaningful = Boolean(
      text(input, "excerpt") || text(input, "description") || youtubeUrl || externalUrl ||
      (options.galleryCount ?? 0) > 0 || (options.linkCount ?? 0) > 0,
    );
    if (!meaningful) errors.push("Add a story, video, link, or gallery image before publishing.");
  }

  if (errors.length || !isMediaCategory(category) || !isMediaType(mediaType)) {
    return { ok: false, errors } as const;
  }

  return {
    ok: true,
    data: {
      title,
      slug,
      category,
      media_type: mediaType,
      excerpt: optionalText(input, "excerpt", 500),
      description: optionalText(input, "description", 50000),
      cover_image_url: coverImageUrl,
      cover_storage_path: coverStoragePath,
      cover_image_alt: optionalText(input, "cover_image_alt", 300),
      youtube_url: youtubeUrl,
      external_url: externalUrl,
      external_label: optionalText(input, "external_label", 100),
      event_date: eventDate,
      location: optionalText(input, "location", 250),
      repertoire: optionalText(input, "repertoire", 10000),
      is_featured: isFeatured,
      is_published: isPublished,
      is_archived: isArchived,
      display_order: displayOrder,
      published_at: isPublished
        ? optionalText(input, "published_at", 40) || new Date().toISOString()
        : null,
    },
  } as const;
}

export function validateMediaLinks(value: unknown) {
  if (!Array.isArray(value)) return { ok: false, error: "Links must be an array." } as const;
  if (value.length > 30) return { ok: false, error: "An entry can have at most 30 related links." } as const;
  const errors: string[] = [];
  const links = value.flatMap((item, index) => {
    const row = item && typeof item === "object" ? item as Record<string, unknown> : {};
    const platform = text(row, "platform", 40);
    const url = text(row, "url", 1000);
    const label = optionalText(row, "label", 100);
    if (!mediaLinkPlatforms.includes(platform as (typeof mediaLinkPlatforms)[number])) errors.push(`Link ${index + 1} has an invalid platform.`);
    if (!url) {
      if (label) errors.push(`Add a URL for related link ${index + 1}, or remove that link.`);
      return [];
    }
    validateSafeUrl(url || null, `Link ${index + 1}`, errors);
    return { platform, label, url };
  }).map((link, display_order) => ({ ...link, display_order }));
  return errors.length ? { ok: false, error: errors.join(" ") } as const : { ok: true, data: links } as const;
}

export function validateGallery(value: unknown, entryId: string) {
  if (!Array.isArray(value)) return { ok: false, error: "Gallery must be an array." } as const;
  if (value.length > 100) return { ok: false, error: "A gallery can hold at most 100 photos." } as const;
  const errors: string[] = [];
  const paths = new Set<string>();
  const gallery = value.map((item, index) => {
    const row = item && typeof item === "object" ? item as Record<string, unknown> : {};
    const storagePath = text(row, "storage_path", 500);
    if (!isSafeMediaStoragePath(storagePath, entryId, "gallery")) errors.push(`Gallery image ${index + 1} has an invalid storage path.`);
    if (paths.has(storagePath)) errors.push(`Gallery image ${index + 1} is already in the gallery.`);
    paths.add(storagePath);
    return {
      image_url: protectedMediaImageUrl(storagePath),
      storage_path: storagePath,
      alt_text: optionalText(row, "alt_text", 300),
      caption: optionalText(row, "caption", 500),
      display_order: index,
    };
  });
  return errors.length ? { ok: false, error: errors.join(" ") } as const : { ok: true, data: gallery } as const;
}

export function validateMediaImageFile(file: { type: string; size: number }) {
  if (!(file.type in extensionByMimeType)) return { ok: false, error: "Upload a JPG, PNG, or WebP image." } as const;
  if (!Number.isFinite(file.size) || file.size <= 0) return { ok: false, error: "The image is empty." } as const;
  if (file.size > MEDIA_IMAGE_MAX_BYTES) return { ok: false, error: "Prepared images must be 3 MB or smaller." } as const;
  return { ok: true, extension: extensionByMimeType[file.type as keyof typeof extensionByMimeType] } as const;
}

export function hasExpectedMediaImageSignature(bytes: Uint8Array, type: string) {
  if (type === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (type === "image/png") return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((value, index) => bytes[index] === value);
  if (type === "image/webp") return bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  return false;
}

export function createMediaStoragePath(entryId: string, kind: "cover" | "gallery", mimeType: string, uniqueId = crypto.randomUUID()) {
  const extension = extensionByMimeType[mimeType as keyof typeof extensionByMimeType];
  if (!uuidPattern.test(entryId) || !extension) throw new Error("Invalid media image destination.");
  return `media/${entryId}/${kind}/${uniqueId}.${extension}`;
}

export function isSafeMediaStoragePath(path: string, entryId?: string, kind?: "cover" | "gallery") {
  if (!path || path.includes("..") || path.includes("\\")) return false;
  const match = path.match(/^media\/([0-9a-f-]{36})\/(cover|gallery)\/[0-9a-f-]{36}\.(jpg|png|webp)$/);
  return Boolean(match && uuidPattern.test(match[1]) && (!entryId || match[1] === entryId) && (!kind || match[2] === kind));
}

export function isMediaId(id: string) {
  return uuidPattern.test(id) && id === id.toLowerCase();
}

export function protectedMediaImageUrl(path: string) {
  return `/api/media/image/${path.split("/").map(encodeURIComponent).join("/")}`;
}
