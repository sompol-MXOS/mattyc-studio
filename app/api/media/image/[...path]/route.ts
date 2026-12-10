import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE, verifyAdminSessionToken } from "../../../../../lib/admin-auth";
import { getMediaPublicClient } from "../../../../../lib/media-public-client";
import { getSupabaseAdmin } from "../../../../../lib/supabase-admin";
import { MEDIA_ENTRY_TABLE, MEDIA_GALLERY_TABLE, MEDIA_IMAGE_BUCKET } from "../../../../../lib/media-types";
import { isPublicMediaState, isSafeMediaStoragePath } from "../../../../../lib/media-validation";

export const dynamic = "force-dynamic";

function unavailable(status = 404) {
  return new NextResponse("Image unavailable", { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: NextRequest, context: RouteContext<"/api/media/image/[...path]">) {
  const { path: segments } = await context.params;
  const path = segments.join("/");
  const [, entryId, kind] = segments;
  if ((kind !== "cover" && kind !== "gallery") || !isSafeMediaStoragePath(path, entryId, kind)) return unavailable();
  const authenticated = verifyAdminSessionToken(request.cookies.get(ADMIN_SESSION_COOKIE)?.value);
  const reader = authenticated ? getSupabaseAdmin() : getMediaPublicClient();
  if (!reader) return unavailable(503);

  let query = reader.from(MEDIA_ENTRY_TABLE).select("is_published,is_archived").eq("id", entryId);
  if (kind === "cover") query = query.eq("cover_storage_path", path);
  const entry = await query.maybeSingle();
  if (entry.error) {
    console.error("[media image] Entry lookup failed", { path, code: entry.error.code });
    return unavailable(503);
  }
  if (!entry.data || (!authenticated && !isPublicMediaState(entry.data))) return unavailable();

  if (kind === "gallery") {
    const gallery = await reader.from(MEDIA_GALLERY_TABLE).select("id")
      .eq("media_entry_id", entryId).eq("storage_path", path).maybeSingle();
    if (gallery.error) {
      console.error("[media image] Gallery lookup failed", { path, code: gallery.error.code });
      return unavailable(503);
    }
    if (!gallery.data) return unavailable();
  }

  const signer = getSupabaseAdmin();
  if (!signer) {
    console.error("[media image] Storage signing configuration is unavailable");
    return unavailable(503);
  }
  const { data, error } = await signer.storage.from(MEDIA_IMAGE_BUCKET).createSignedUrl(path, 60);
  if (error || !data?.signedUrl) {
    console.error("[media image] Storage signing failed", { path, error });
    return unavailable();
  }
  const response = NextResponse.redirect(data.signedUrl, 307);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}
