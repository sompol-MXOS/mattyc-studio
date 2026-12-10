import { NextRequest, NextResponse } from "next/server";
import { mediaAdminWriteStatus } from "../../../../../lib/media-admin-request";
import { processMediaImage } from "../../../../../lib/media-image-processing";
import { getSupabaseAdmin } from "../../../../../lib/supabase-admin";
import { MEDIA_ENTRY_TABLE, MEDIA_IMAGE_BUCKET } from "../../../../../lib/media-types";
import {
  createMediaStoragePath,
  hasExpectedMediaImageSignature,
  isMediaId,
  protectedMediaImageUrl,
  validateMediaImageFile,
} from "../../../../../lib/media-validation";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const denied = mediaAdminWriteStatus(request);
  if (denied) return NextResponse.json({ error: "Admin session and same-origin request required." }, { status: denied });
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const entryId = form?.get("entryId");
  const kind = form?.get("kind");
  if (!(file instanceof File)) return NextResponse.json({ error: "An image is required." }, { status: 400 });
  if (typeof entryId !== "string" || !isMediaId(entryId) || (kind !== "cover" && kind !== "gallery")) {
    return NextResponse.json({ error: "Save the draft before uploading images." }, { status: 400 });
  }
  const validation = validateMediaImageFile(file);
  if (!validation.ok) return NextResponse.json({ error: validation.error }, { status: 400 });
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!hasExpectedMediaImageSignature(bytes, file.type)) {
    return NextResponse.json({ error: "The image contents do not match its file type." }, { status: 400 });
  }
  const supabase = getSupabaseAdmin();
  if (!supabase) return NextResponse.json({ error: "Server-side Supabase access is not configured." }, { status: 503 });
  const { data: entry, error: lookupError } = await supabase.from(MEDIA_ENTRY_TABLE).select("id").eq("id", entryId).maybeSingle();
  if (lookupError) {
    console.error("[media upload] Entry lookup failed", { entryId, code: lookupError.code });
    return NextResponse.json({ error: "Could not check the entry. Try again." }, { status: 503 });
  }
  if (!entry) return NextResponse.json({ error: "Media draft not found." }, { status: 404 });

  let optimized: Awaited<ReturnType<typeof processMediaImage>>;
  try {
    const longEdge = kind === "cover" ? 1920 : 2000;
    optimized = await processMediaImage(bytes, longEdge);
  } catch {
    return NextResponse.json({ error: "The image could not be decoded safely." }, { status: 400 });
  }

  let path: string;
  try {
    path = createMediaStoragePath(entryId, kind, "image/webp");
  } catch {
    return NextResponse.json({ error: "Invalid media image destination." }, { status: 400 });
  }
  const upload = await supabase.storage.from(MEDIA_IMAGE_BUCKET).upload(path, optimized.data, {
    contentType: "image/webp",
    cacheControl: "60",
    upsert: false,
  });
  if (upload.error) {
    console.error("[media upload] Storage request failed", { path, error: upload.error });
    return NextResponse.json({ error: "Could not store this photo. Try uploading it again." }, { status: 503 });
  }
  return NextResponse.json({ path, url: protectedMediaImageUrl(path), width: optimized.info.width, height: optimized.info.height }, { status: 201 });
}
