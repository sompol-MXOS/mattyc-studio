import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE, verifyAdminSessionToken } from "../../../../lib/admin-auth";
import { getSupabaseAdmin } from "../../../../lib/supabase-admin";
import { MEDIA_ENTRY_TABLE, type MediaEntry } from "../../../../lib/media-types";
import { isMediaId, isSafeMediaStoragePath, validateGallery, validateMediaEntry, validateMediaLinks } from "../../../../lib/media-validation";
import { mediaAdminWriteStatus } from "../../../../lib/media-admin-request";
import { getAdminMediaEntry } from "../../../../lib/media-data";

const entryColumns = "id,title,slug,category,media_type,excerpt,description,cover_image_url,cover_storage_path,cover_image_alt,youtube_url,external_url,external_label,event_date,location,repertoire,is_featured,is_published,is_archived,display_order,published_at,created_at,updated_at";

function authorized(request: NextRequest) {
  return verifyAdminSessionToken(request.cookies.get(ADMIN_SESSION_COOKIE)?.value);
}

function unavailable() {
  return NextResponse.json({ error: "Server-side Supabase admin access is not configured." }, { status: 503 });
}

function migrationMissing(error: { code?: string; message?: string } | null) {
  return Boolean(error && (error.code === "42P01" || error.code === "PGRST205" || error.message?.includes("media_entries")));
}

function refreshMedia(slug?: string, previousSlug?: string) {
  revalidatePath("/media");
  revalidatePath("/journey");
  revalidatePath("/media/[slug]", "page");
  if (slug) revalidatePath(`/media/${slug}`);
  if (previousSlug && previousSlug !== slug) revalidatePath(`/media/${previousSlug}`);
  revalidatePath("/sitemap.xml");
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: "Admin session required." }, { status: 401 });
  const supabase = getSupabaseAdmin();
  if (!supabase) return unavailable();
  const id = request.nextUrl.searchParams.get("id");
  if (id) {
    if (!isMediaId(id)) return NextResponse.json({ error: "Invalid media entry ID." }, { status: 400 });
    try {
      const entry = await getAdminMediaEntry(id);
      return entry ? NextResponse.json({ entry }) : NextResponse.json({ error: "Media entry not found." }, { status: 404 });
    } catch {
      return NextResponse.json({ error: "Could not load this entry. Try again." }, { status: 503 });
    }
  }

  const page = Math.max(1, Number(request.nextUrl.searchParams.get("page")) || 1);
  const pageSize = 30;
  let query = supabase.from(MEDIA_ENTRY_TABLE).select(entryColumns, { count: "exact" });
  const category = request.nextUrl.searchParams.get("category");
  const status = request.nextUrl.searchParams.get("status");
  const mediaType = request.nextUrl.searchParams.get("mediaType");
  const search = request.nextUrl.searchParams.get("search")?.replace(/[^\p{L}\p{N}\s'"-]/gu, " ").slice(0, 100);
  if (category && category !== "all") query = query.eq("category", category);
  if (mediaType && mediaType !== "all") query = query.eq("media_type", mediaType);
  if (status === "published") query = query.eq("is_published", true).eq("is_archived", false);
  if (status === "draft") query = query.eq("is_published", false).eq("is_archived", false);
  if (status === "archived") query = query.eq("is_archived", true);
  if (search) query = query.ilike("title", `%${search}%`);
  const result = await query.order("updated_at", { ascending: false }).range((page - 1) * pageSize, page * pageSize - 1);
  if (migrationMissing(result.error)) return NextResponse.json({ error: "Apply the reviewed Media Center migration before using this admin.", migrationRequired: true }, { status: 503 });
  if (result.error) return NextResponse.json({ error: result.error.message }, { status: 500 });

  const counts = await Promise.all([
    supabase.from(MEDIA_ENTRY_TABLE).select("id", { count: "exact", head: true }),
    supabase.from(MEDIA_ENTRY_TABLE).select("id", { count: "exact", head: true }).eq("is_published", true).eq("is_archived", false),
    supabase.from(MEDIA_ENTRY_TABLE).select("id", { count: "exact", head: true }).eq("is_published", false).eq("is_archived", false),
    supabase.from(MEDIA_ENTRY_TABLE).select("id", { count: "exact", head: true }).eq("is_archived", true),
  ]);
  return NextResponse.json({
    entries: (result.data ?? []) as MediaEntry[], count: result.count ?? 0, page, pageSize,
    summary: { total: counts[0].count ?? 0, published: counts[1].count ?? 0, drafts: counts[2].count ?? 0, archived: counts[3].count ?? 0 },
  });
}

type MutationBody = { id?: unknown; data?: unknown; gallery?: unknown; links?: unknown };

async function saveEntry(request: NextRequest, createEntry: boolean) {
  const denied = mediaAdminWriteStatus(request);
  if (denied) return NextResponse.json({ error: "Admin session and same-origin request required." }, { status: denied });
  const supabase = getSupabaseAdmin();
  if (!supabase) return unavailable();

  const body = await request.json().catch(() => null) as MutationBody | null;
  const id = typeof body?.id === "string" ? body.id : "";
  if (!isMediaId(id) || !body?.data || typeof body.data !== "object" || Array.isArray(body.data)) {
    return NextResponse.json({ error: "A valid media entry ID and data are required." }, { status: 400 });
  }
  const gallery = validateGallery(body.gallery ?? [], id);
  const links = validateMediaLinks(body.links ?? []);
  if (!gallery.ok || !links.ok) {
    return NextResponse.json({ error: !gallery.ok ? gallery.error : !links.ok ? links.error : "" }, { status: 400 });
  }
  const validation = validateMediaEntry(body.data as Record<string, unknown>, {
    galleryCount: gallery.data.length, linkCount: links.data.filter((link) => link.url).length,
  });
  if (!validation.ok) return NextResponse.json({ error: validation.errors.join(" ") }, { status: 400 });
  const coverPath = validation.data.cover_storage_path;
  if (coverPath && !isSafeMediaStoragePath(coverPath, id, "cover")) {
    return NextResponse.json({ error: "Cover image path does not belong to this media entry." }, { status: 400 });
  }
  const version = (body.data as Record<string, unknown>).updated_at;
  if (!createEntry && (typeof version !== "string" || !Number.isFinite(Date.parse(version)))) {
    return NextResponse.json({ error: "Reopen this entry before saving changes." }, { status: 409 });
  }

  const previous = createEntry
    ? null
    : await supabase.from(MEDIA_ENTRY_TABLE).select("slug,updated_at").eq("id", id).maybeSingle();
  if (previous?.error) {
    console.error("[media save] Entry lookup failed", { id, code: previous.error.code });
    return NextResponse.json({ error: "Could not check the current entry. Try again." }, { status: 503 });
  }
  const previousData = previous?.data;
  if (!createEntry && !previousData) return NextResponse.json({ error: "Media entry not found." }, { status: 404 });
  if (!createEntry && previousData?.updated_at !== version) {
    return NextResponse.json({ error: "This entry changed after you opened it. Reopen it before saving." }, { status: 409 });
  }

  const desiredFeatured = validation.data.is_featured;
  const entryData = { ...validation.data, is_featured: false };
  const entryWrite = createEntry
    ? await supabase.from(MEDIA_ENTRY_TABLE).insert({ id, ...entryData }).select("id").single()
    : await supabase.from(MEDIA_ENTRY_TABLE).update(entryData).eq("id", id).eq("updated_at", version).select("id").maybeSingle();
  if (entryWrite.error) {
    if (entryWrite.error.code === "23505") return NextResponse.json({ error: "That slug is already in use." }, { status: 409 });
    if (["23514", "22007", "22008"].includes(entryWrite.error.code ?? "")) {
      return NextResponse.json({ error: "Check the entry's date, photos, and publication settings." }, { status: 400 });
    }
    console.error("[media save] Entry write failed", { id, code: entryWrite.error.code, message: entryWrite.error.message });
    return NextResponse.json({ error: "Could not save this media entry. Try again." }, { status: 503 });
  }
  if (!entryWrite.data) {
    return NextResponse.json({ error: "This entry changed after you opened it. Reopen it before saving." }, { status: 409 });
  }

  const childrenWrite = await supabase.rpc("replace_media_entry_children", {
    target_id: id, gallery_payload: gallery.data, links_payload: links.data,
  });
  if (childrenWrite.error) {
    console.error("[media save] Child rows failed", { id, code: childrenWrite.error.code, message: childrenWrite.error.message });
    return NextResponse.json({ error: "The entry fields were saved, but its gallery or links were not. Reopen the entry and try again." }, { status: 503 });
  }

  if (desiredFeatured) {
    const featuredWrite = await supabase.rpc("set_featured_media_entry", { target_id: id });
    if (featuredWrite.error) {
      console.error("[media save] Featured selection failed", { id, code: featuredWrite.error.code, message: featuredWrite.error.message });
      return NextResponse.json({ error: "The entry was saved, but featured media could not be updated. Reopen it and try again." }, { status: 503 });
    }
  }

  const saved = await getAdminMediaEntry(id);
  if (!saved) return NextResponse.json({ error: "The entry was saved but could not be reloaded." }, { status: 503 });
  try {
    refreshMedia(saved.slug, previousData?.slug);
  } catch (error) {
    console.error("[media save] Cache refresh failed after save", { id, error });
  }
  return NextResponse.json({ entry: saved }, { status: createEntry ? 201 : 200 });
}

export function POST(request: NextRequest) {
  return saveEntry(request, true);
}

export function PATCH(request: NextRequest) {
  return saveEntry(request, false);
}
