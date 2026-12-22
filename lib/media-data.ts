import "server-only";

import { cache } from "react";
import { getSupabaseAdmin } from "./supabase-admin";
import { getMediaPublicClient } from "./media-public-client";
import {
  MEDIA_ENTRY_TABLE,
  MEDIA_GALLERY_TABLE,
  MEDIA_LINKS_TABLE,
  type MediaEntry,
  type MediaEntryDetail,
  type MediaGalleryImage,
  type MediaEntryLink,
} from "./media-types";

const entryColumns = "id,title,slug,category,media_type,excerpt,description,cover_image_url,cover_storage_path,cover_image_alt,youtube_url,external_url,external_label,event_date,location,repertoire,is_featured,is_published,is_archived,display_order,published_at,created_at,updated_at";

export type MediaDataState = "ready" | "unconfigured" | "migration-required" | "error";
export type MediaDataResult<T> = { data: T; state: MediaDataState; error: string | null };

function missingSchema(error: { code?: string; message?: string } | null) {
  return Boolean(error && (error.code === "42P01" || error.code === "PGRST205"));
}

function unavailable<T>(data: T): MediaDataResult<T> {
  return { data, state: "unconfigured", error: null };
}

function mediaReadError<T>(operation: string, data: T, error: { code?: string; message?: string }): MediaDataResult<T> {
  const state = missingSchema(error) ? "migration-required" : "error";
  console.error("[media read] Query failed", { operation, state, code: error.code, message: error.message });
  return { data, state, error: null };
}

export async function getPublishedMediaEntries(options: {
  category?: string;
  search?: string;
  page?: number;
  pageSize?: number;
  timeline?: boolean;
} = {}): Promise<MediaDataResult<{ entries: MediaEntry[]; count: number }>> {
  const supabase = getMediaPublicClient();
  if (!supabase) return unavailable({ entries: [], count: 0 });

  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(24, Math.max(1, options.pageSize ?? 12));
  const from = (page - 1) * pageSize;
  let query = supabase
    .from(MEDIA_ENTRY_TABLE)
    .select(entryColumns, { count: "exact" })
    .eq("is_published", true)
    .eq("is_archived", false);

  if (options.category) query = query.eq("category", options.category);
  if (options.timeline) query = query.not("event_date", "is", null);
  const safeSearch = options.search?.trim().replace(/[^\p{L}\p{N}\s'"-]/gu, " ").replace(/\s+/g, " ").slice(0, 100);
  if (safeSearch) {
    query = query.or(`title.ilike.%${safeSearch}%,description.ilike.%${safeSearch}%,repertoire.ilike.%${safeSearch}%`);
  }

  // The Journey is chronological, independent of Media Center's editorial ordering.
  if (!options.timeline) query = query.order("display_order", { ascending: true, nullsFirst: false });
  const { data, error, count } = await query
    .order("event_date", { ascending: false, nullsFirst: false })
    .order("published_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + pageSize - 1);

  if (error) return mediaReadError("listing", { entries: [], count: 0 }, error);
  return { data: { entries: (data ?? []) as MediaEntry[], count: count ?? 0 }, state: "ready", error: null };
}

export const getFeaturedMediaEntry = cache(async (): Promise<MediaDataResult<MediaEntry | null>> => {
  const supabase = getMediaPublicClient();
  if (!supabase) return unavailable(null);

  const featured = await supabase
    .from(MEDIA_ENTRY_TABLE)
    .select(entryColumns)
    .eq("is_published", true)
    .eq("is_archived", false)
    .eq("is_featured", true)
    .maybeSingle();
  if (featured.error) return mediaReadError("featured", null, featured.error);
  if (featured.data) return { data: featured.data as MediaEntry, state: "ready", error: null };

  const fallback = await supabase
    .from(MEDIA_ENTRY_TABLE)
    .select(entryColumns)
    .eq("is_published", true)
    .eq("is_archived", false)
    .order("event_date", { ascending: false, nullsFirst: false })
    .order("published_at", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();
  if (fallback.error) return mediaReadError("featured fallback", null, fallback.error);
  return { data: (fallback.data as MediaEntry | null) ?? null, state: "ready", error: null };
});

export const getPublishedMediaBySlug = cache(async (slug: string): Promise<MediaDataResult<MediaEntryDetail | null>> => {
  const supabase = getMediaPublicClient();
  if (!supabase) return unavailable(null);
  const entryResult = await supabase
    .from(MEDIA_ENTRY_TABLE)
    .select(entryColumns)
    .eq("slug", slug)
    .eq("is_published", true)
    .eq("is_archived", false)
    .maybeSingle();
  if (entryResult.error) return mediaReadError("detail", null, entryResult.error);
  if (!entryResult.data) return { data: null, state: "ready", error: null };
  const entry = entryResult.data as MediaEntry;
  const [galleryResult, linksResult] = await Promise.all([
    supabase.from(MEDIA_GALLERY_TABLE).select("id,media_entry_id,image_url,storage_path,alt_text,caption,display_order,created_at").eq("media_entry_id", entry.id).order("display_order"),
    supabase.from(MEDIA_LINKS_TABLE).select("id,media_entry_id,platform,label,url,display_order,created_at").eq("media_entry_id", entry.id).order("display_order"),
  ]);
  const error = galleryResult.error ?? linksResult.error;
  if (error) return mediaReadError("detail children", null, error);
  return {
    data: {
      ...entry,
      gallery: (galleryResult.data ?? []) as MediaGalleryImage[],
      links: (linksResult.data ?? []) as MediaEntryLink[],
    },
    state: "ready",
    error: null,
  };
});

export async function getRelatedMedia(entry: MediaEntry, limit = 3) {
  const supabase = getMediaPublicClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from(MEDIA_ENTRY_TABLE)
    .select(entryColumns)
    .eq("category", entry.category)
    .eq("is_published", true)
    .eq("is_archived", false)
    .neq("id", entry.id)
    .order("event_date", { ascending: false, nullsFirst: false })
    .limit(limit);
  if (error) return mediaReadError("related", [], error).data;
  return (data ?? []) as MediaEntry[];
}

export async function getAdminMediaEntry(id: string): Promise<MediaEntryDetail | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;
  const entryResult = await supabase.from(MEDIA_ENTRY_TABLE).select(entryColumns).eq("id", id).maybeSingle();
  if (entryResult.error) {
    mediaReadError("admin detail", null, entryResult.error);
    throw new Error("Media entry lookup failed.");
  }
  if (!entryResult.data) return null;
  const [galleryResult, linksResult] = await Promise.all([
    supabase.from(MEDIA_GALLERY_TABLE).select("*").eq("media_entry_id", id).order("display_order"),
    supabase.from(MEDIA_LINKS_TABLE).select("*").eq("media_entry_id", id).order("display_order"),
  ]);
  const error = galleryResult.error ?? linksResult.error;
  if (error) {
    mediaReadError("admin detail children", null, error);
    throw new Error("Media entry children lookup failed.");
  }
  return {
    ...(entryResult.data as MediaEntry),
    gallery: (galleryResult.data ?? []) as MediaGalleryImage[],
    links: (linksResult.data ?? []) as MediaEntryLink[],
  };
}
