import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CLIENT_MEDIA_MAX_LONG_EDGE, CLIENT_MEDIA_TARGET_BYTES } from "../lib/client-media-image.ts";
import { moveGalleryPhoto } from "../lib/client-media-gallery.ts";
import { isMediaWriteOrigin } from "../lib/media-request-origin.ts";
import { youtubeThumbnail } from "../lib/media-thumbnail.ts";
import {
  createMediaStoragePath,
  extractYouTubeId,
  isTikTokLink,
  hasExpectedMediaImageSignature,
  isConflictingSlug,
  isMediaCategory,
  isMediaType,
  isPublicMediaState,
  isSafeMediaStoragePath,
  mediaSlugify,
  validateMediaEntry,
  validateGallery,
  validateMediaLinks,
  validateMediaImageFile,
  validateSafeUrl,
} from "../lib/media-validation.ts";

test("normalizes stable media slugs and detects uniqueness conflicts", () => {
  assert.equal(mediaSlugify("  Bartók: Behind the Scenes! "), "bartok-behind-the-scenes");
  assert.equal(isConflictingSlug("existing-id", "current-id"), true);
  assert.equal(isConflictingSlug("current-id", "current-id"), false);
});

test("gallery moves preserve photo metadata and persist in the selected order", () => {
  const first = { id: "first", caption: "Opening", alt_text: "Piano", display_order: 0 };
  const second = { id: "second", caption: "Finale", alt_text: "Stage", display_order: 1 };
  const original = [first, second];
  const moved = moveGalleryPhoto(original, "first", "second");
  assert.deepEqual(moved, [second, first]);
  assert.deepEqual(original, [first, second]);
  assert.equal(moved[1], first);
  assert.equal(moveGalleryPhoto(moved, "first", "first"), moved);
  assert.equal(moveGalleryPhoto(moved, "first", "missing"), moved);
});

test("validates the six categories and six media types", () => {
  for (const category of ["performances", "competitions", "behind-the-scenes", "artist-life", "press-interviews", "creative-projects"]) assert.equal(isMediaCategory(category), true);
  for (const type of ["Photo", "Gallery", "Video", "Audio", "Article", "Mixed Media"]) assert.equal(isMediaType(type), true);
  assert.equal(isMediaCategory("social-feed"), false);
  assert.equal(isMediaType("Executable"), false);
});

test("extracts supported YouTube IDs and rejects unsafe or unrelated URLs", () => {
  const id = "dQw4w9WgXcQ";
  assert.equal(extractYouTubeId(`https://www.youtube.com/watch?v=${id}`), id);
  assert.equal(extractYouTubeId(`https://youtu.be/${id}`), id);
  assert.equal(extractYouTubeId(`https://youtube.com/shorts/${id}`), id);
  assert.equal(extractYouTubeId(`https://youtube.com/embed/${id}`), id);
  assert.equal(extractYouTubeId("https://example.com/video"), null);
  assert.equal(extractYouTubeId("javascript:alert(1)"), null);
  const errors = []; validateSafeUrl("javascript:alert(1)", "Link", errors); assert.equal(errors.length, 1);
});

test("recognizes TikTok links without accepting unrelated hosts or protocols", () => {
  assert.equal(isTikTokLink("https://www.tiktok.com/@artist/video/123"), true);
  assert.equal(isTikTokLink("https://vm.tiktok.com/example/"), true);
  assert.equal(isTikTokLink("https://tiktok.com.example.org/video/123"), false);
  assert.equal(isTikTokLink("ftp://www.tiktok.com/video/123"), false);
});

test("allows incomplete drafts but requires meaningful published content", () => {
  const draft = validateMediaEntry({ title: "Draft", slug: "draft", category: "performances", media_type: "Photo" });
  assert.equal(draft.ok, true);
  const invalidPublish = validateMediaEntry({ title: "Publish", slug: "publish", category: "performances", media_type: "Photo", is_published: true });
  assert.equal(invalidPublish.ok, false);
  const published = validateMediaEntry({ title: "Publish", slug: "publish", category: "performances", media_type: "Gallery", is_published: true, cover_storage_path: "media/11111111-1111-4111-8111-111111111111/cover/22222222-2222-4222-8222-222222222222.jpg", cover_image_url: "/api/media/image/media/11111111-1111-4111-8111-111111111111/cover/22222222-2222-4222-8222-222222222222.jpg" }, { galleryCount: 1 });
  assert.equal(published.ok, true);
});

test("archive state forces unpublished and unfeatured", () => {
  const result = validateMediaEntry({ title: "Archive", slug: "archive", category: "artist-life", media_type: "Article", is_published: true, is_featured: true, is_archived: true });
  assert.equal(result.ok, true);
  assert.equal(result.data.is_published, false);
  assert.equal(result.data.is_featured, false);
  assert.equal(isPublicMediaState({ is_published: true, is_archived: false }), true);
  assert.equal(isPublicMediaState({ is_published: true, is_archived: true }), false);
  assert.equal(isPublicMediaState({ is_published: false, is_archived: false }), false);
});

test("builds and validates entry-scoped storage paths", () => {
  const entry = "11111111-1111-4111-8111-111111111111";
  const image = "22222222-2222-4222-8222-222222222222";
  const path = createMediaStoragePath(entry, "gallery", "image/webp", image);
  assert.equal(path, `media/${entry}/gallery/${image}.webp`);
  assert.equal(isSafeMediaStoragePath(path, entry, "gallery"), true);
  assert.equal(isSafeMediaStoragePath(path.replace("/gallery/", "/GALLERY/")), false);
  assert.equal(isSafeMediaStoragePath("../private/file.jpg"), false);
  assert.equal(isSafeMediaStoragePath(path, "33333333-3333-4333-8333-333333333333", "gallery"), false);
});

test("checks actual image signatures and rejects executable content", () => {
  assert.equal(CLIENT_MEDIA_MAX_LONG_EDGE, 2000);
  assert.equal(CLIENT_MEDIA_TARGET_BYTES, 3 * 1024 * 1024);
  assert.equal(validateMediaImageFile({ type: "image/webp", size: 1024 }).ok, true);
  assert.equal(validateMediaImageFile({ type: "image/svg+xml", size: 1024 }).ok, false);
  assert.equal(validateMediaImageFile({ type: "image/jpeg", size: 3 * 1024 * 1024 + 1 }).ok, false);
  assert.equal(hasExpectedMediaImageSignature(Uint8Array.from([0xff, 0xd8, 0xff]), "image/jpeg"), true);
  assert.equal(hasExpectedMediaImageSignature(Uint8Array.from([0x4d, 0x5a, 0x90]), "image/jpeg"), false);
});

test("migration enforces RLS, one featured entry, private storage, and public parent visibility", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261125000000_add_media_center.sql", import.meta.url), "utf8");
  assert.match(sql, /enable row level security/);
  assert.match(sql, /media_entries_single_featured_idx/);
  assert.match(sql, /is_published = true[\s\S]*is_archived = false/);
  assert.match(sql, /'media-images'[\s\S]*false/);
  assert.match(sql, /revoke all on function public\.set_media_entry_updated_at\(\)/);
  assert.match(sql, /revoke all on function public\.replace_media_entry_children/);
});

test("admin routes enforce signed sessions and same-origin writes, and preview is server protected", () => {
  const adminRoute = readFileSync(new URL("../app/api/admin/media/route.ts", import.meta.url), "utf8");
  const uploadRoute = readFileSync(new URL("../app/api/admin/media/upload/route.ts", import.meta.url), "utf8");
  const previewPage = readFileSync(new URL("../app/admin/media/preview/[id]/page.tsx", import.meta.url), "utf8");
  const adminGuard = readFileSync(new URL("../lib/media-admin-request.ts", import.meta.url), "utf8");
  assert.match(adminGuard, /!verifyAdminSessionToken.*return 401/);
  assert.match(adminGuard, /!isMediaWriteOrigin.*return 403/);
  for (const route of [adminRoute, uploadRoute]) {
    assert.match(route, /mediaAdminWriteStatus\(request\)[\s\S]*if \(denied\) return/);
  }
  assert.match(uploadRoute, /hasExpectedMediaImageSignature/);
  assert.match(uploadRoute, /processMediaImage\(bytes, longEdge\)/);
  assert.match(uploadRoute, /storage\.from\(MEDIA_IMAGE_BUCKET\)\.upload/);
  assert.doesNotMatch(uploadRoute, /media_image_lifecycle|complete_media_image_upload|\.remove\(/);
  assert.match(adminRoute, /isSafeMediaStoragePath\(coverPath, id, "cover"\)/);
  assert.match(adminRoute, /\.rpc\("replace_media_entry_children"/);
  assert.match(adminRoute, /\.rpc\("set_featured_media_entry"/);
  assert.doesNotMatch(adminRoute, /save_media_entry|cleanupPaths/);
  assert.match(previewPage, /isAdminAuthenticated/);
  assert.match(previewPage, /redirect\("\/admin\/media"\)/);
});

test("media mutations require the exact origin, including scheme and port", () => {
  const origin = "http://localhost:3000";
  assert.equal(isMediaWriteOrigin(origin, "http:", "localhost:3000"), true);
  assert.equal(isMediaWriteOrigin("https://example.com", "https:", "example.com:443"), true);
  assert.equal(isMediaWriteOrigin(origin, "http:", "localhost:3000/"), false);
  assert.equal(isMediaWriteOrigin(origin, "http:", null), false);
  for (const candidate of [null, "null", "https://localhost:3000", "http://localhost:3001"]) {
    assert.equal(isMediaWriteOrigin(candidate, "http:", "localhost:3000"), false);
  }
});

test("gallery rejects duplicate and cross-entry paths and assigns array order", () => {
  const entryId = "11111111-1111-4111-8111-111111111111";
  const first = { storage_path: createMediaStoragePath(entryId, "gallery", "image/webp") };
  const second = { storage_path: createMediaStoragePath(entryId, "gallery", "image/webp") };
  assert.equal(validateGallery([first, first], entryId).ok, false);
  assert.equal(validateGallery([first], "22222222-2222-4222-8222-222222222222").ok, false);
  assert.deepEqual(validateGallery([second, first], entryId).data.map((photo) => photo.display_order), [0, 1]);
});

test("YouTube thumbnail fallback advances through three sizes then stops", () => {
  const id = "dQw4w9WgXcQ";
  assert.match(youtubeThumbnail(id, 0), /maxresdefault\.jpg$/);
  assert.match(youtubeThumbnail(id, 1), /hqdefault\.jpg$/);
  assert.match(youtubeThumbnail(id, 2), /\/default\.jpg$/);
  assert.equal(youtubeThumbnail(id, 3), null);
  assert.equal(youtubeThumbnail("../invalid", 0), null);
});

test("related links reject incomplete labeled rows and keep contiguous order", () => {
  const empty = { platform: "Other", label: "", url: "" };
  assert.deepEqual(validateMediaLinks([empty, { ...empty, url: "https://example.com" }]).data,
    [{ platform: "Other", label: null, url: "https://example.com", display_order: 0 }]);
  assert.equal(validateMediaLinks([{ ...empty, label: "Programme" }]).ok, false);
  assert.equal(validateMediaLinks(Array(31).fill(empty)).ok, false);
});

test("admin login uses durable Supabase-backed throttling", () => {
  const sessionRoute = readFileSync(new URL("../app/api/admin/session/route.ts", import.meta.url), "utf8");
  const migration = readFileSync(new URL("../supabase/migrations/20261125000001_add_admin_login_rate_limits.sql", import.meta.url), "utf8");
  assert.match(sessionRoute, /getAdminLoginDelay/);
  assert.match(sessionRoute, /recordAdminLoginFailure/);
  assert.match(sessionRoute, /Retry-After/);
  assert.match(migration, /for update/);
  assert.match(migration, /set search_path = ''/);
  assert.match(migration, /revoke all on function public\.record_admin_login_failure/);
});

test("protected media images avoid persistent signed URL and optimizer caches", () => {
  const imageRoute = readFileSync(new URL("../app/api/media/image/[...path]/route.ts", import.meta.url), "utf8");
  const uploadRoute = readFileSync(new URL("../app/api/admin/media/upload/route.ts", import.meta.url), "utf8");
  const mediaPhoto = readFileSync(new URL("../app/media/MediaPhoto.tsx", import.meta.url), "utf8");
  assert.match(imageRoute, /createSignedUrl\(path, 60\)/);
  assert.match(imageRoute, /Cache-Control", "private, no-store"/);
  assert.match(uploadRoute, /cacheControl: "60"/);
  assert.match(mediaPhoto, /unoptimized/);
});

test("Journey uses the published media source with dated chronological ordering and mutation revalidation", () => {
  const page = readFileSync(new URL("../app/journey/page.tsx", import.meta.url), "utf8");
  const queries = readFileSync(new URL("../lib/media-data.ts", import.meta.url), "utf8");
  const route = readFileSync(new URL("../app/api/admin/media/route.ts", import.meta.url), "utf8");
  const listing = queries.split("export const getFeaturedMediaEntry")[0];
  assert.match(page, /getPublishedMediaEntries\(\{ timeline: true, page, pageSize \}\)/);
  assert.match(page, /if \(!entry.event_date\) continue/);
  assert.match(page, /href=\{`\/media\/\$\{entry.slug\}`\}/);
  assert.match(page, /<MediaPhoto src=\{entry.cover_image_url\}/);
  assert.match(page, /href="\/journey\/road-to-2027-van-cliburn"/);
  assert.match(listing, /\.eq\("is_published", true\)\s*\.eq\("is_archived", false\)/);
  assert.match(listing, /if \(options.timeline\) query = query.not\("event_date", "is", null\)/);
  assert.match(listing, /if \(!options.timeline\) query = query.order\("display_order"/);
  assert.match(listing, /\.order\("event_date", \{ ascending: false, nullsFirst: false \}\)/);
  assert.match(route, /revalidatePath\("\/journey"\)/);
});

test("Media archive shows clickable photo-only tiles while preserving filtering and detail stories", () => {
  const archive = readFileSync(new URL("../app/media/page.tsx", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../app/media/media-archive.module.css", import.meta.url), "utf8");
  const detail = readFileSync(new URL("../app/media/MediaDetailView.tsx", import.meta.url), "utf8");
  assert.match(archive, /entries\.map\(\(entry\)/);
  assert.match(archive, /href=\{\x60\/media\/\$\{entry.slug\}\x60\} aria-label=\{entry.title\}/);
  assert.match(archive, /<MediaPhoto src=\{entry.cover_image_url\}/);
  assert.doesNotMatch(archive, /MediaLightbox|<MediaCard\b|entry\.excerpt|entry\.event_date|getFeaturedMediaEntry/);
  assert.match(archive, /getPublishedMediaEntries\(\{ category:/);
  assert.match(archive, /role="search"/);
  assert.match(archive, /aria-label="Media pages"/);
  assert.match(styles, /grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(styles, /\.tile:focus-visible/);
  assert.match(detail, /entry\.repertoire/);
  assert.match(detail, /MediaLightbox/);
});
