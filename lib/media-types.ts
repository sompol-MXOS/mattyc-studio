export const MEDIA_ENTRY_TABLE = "media_entries";
export const MEDIA_GALLERY_TABLE = "media_gallery_images";
export const MEDIA_LINKS_TABLE = "media_entry_links";
export const MEDIA_IMAGE_BUCKET = "media-images";

export const mediaCategories = [
  { id: "performances", label: "Performances" },
  { id: "competitions", label: "Competitions" },
  { id: "behind-the-scenes", label: "Behind the Scenes" },
  { id: "artist-life", label: "Artist Life" },
  { id: "press-interviews", label: "Press & Interviews" },
  { id: "creative-projects", label: "Creative Projects" },
] as const;

export const mediaTypes = ["Photo", "Gallery", "Video", "Audio", "Article", "Mixed Media"] as const;
export const mediaLinkPlatforms = [
  "Spotify",
  "Apple Music",
  "YouTube Music",
  "YouTube",
  "Instagram",
  "TikTok",
  "Facebook",
  "External website",
  "Press article",
  "Other",
] as const;

export type MediaCategory = (typeof mediaCategories)[number]["id"];
export type MediaType = (typeof mediaTypes)[number];

export type MediaEntry = {
  id: string;
  title: string;
  slug: string;
  category: MediaCategory;
  media_type: MediaType;
  excerpt: string | null;
  description: string | null;
  cover_image_url: string | null;
  cover_storage_path: string | null;
  cover_image_alt: string | null;
  youtube_url: string | null;
  external_url: string | null;
  external_label: string | null;
  event_date: string | null;
  location: string | null;
  repertoire: string | null;
  is_featured: boolean;
  is_published: boolean;
  is_archived: boolean;
  display_order: number | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
};

export type MediaGalleryImage = {
  id: string;
  media_entry_id: string;
  image_url: string;
  storage_path: string;
  alt_text: string | null;
  caption: string | null;
  display_order: number;
  created_at: string;
};

export type MediaEntryLink = {
  id: string;
  media_entry_id: string;
  platform: string;
  label: string | null;
  url: string;
  display_order: number;
  created_at: string;
};

export type MediaEntryDetail = MediaEntry & {
  gallery: MediaGalleryImage[];
  links: MediaEntryLink[];
};

export function mediaCategoryLabel(category: string) {
  return mediaCategories.find((item) => item.id === category)?.label ?? category;
}
