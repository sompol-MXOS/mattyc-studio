import { MediaPhoto } from "./MediaPhoto";
import Link from "next/link";
import { mediaCategoryLabel, type MediaEntry } from "../../lib/media-types";
import { extractYouTubeId, isTikTokLink } from "../../lib/media-validation";
import { MediaLightbox } from "./MediaLightbox";

export function isVideoTile(entry: MediaEntry) {
  return entry.media_type === "Video" || Boolean(
    extractYouTubeId(entry.youtube_url) || extractYouTubeId(entry.external_url) || isTikTokLink(entry.external_url),
  );
}

export function formatMediaDate(value: string | null) {
  if (!value) return null;
  return new Intl.DateTimeFormat("en", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${value}T00:00:00Z`));
}

export function MediaCard({ entry }: { entry: MediaEntry }) {
  const date = formatMediaDate(entry.event_date);
  const video = isVideoTile(entry);
  const alt = entry.cover_image_alt || entry.title;
  return (
    <article className="media-center-card">
      {!video && entry.cover_image_url ? (
        <MediaLightbox images={[{ id: entry.id, image_url: entry.cover_image_url, alt_text: alt, caption: null }]}
          thumbnail={{ className: "media-center-card-image", sizes: "33vw" }} />
      ) : (
        <Link className="media-center-card-image" href={`/media/${entry.slug}`}>
          <MediaPhoto src={entry.cover_image_url} alt={alt} sizes="33vw" />
          {video ? <span className="media-play-mark" aria-label="Includes video">▶</span> : null}
        </Link>
      )}
      <div className="media-center-card-copy">
        <div className="media-center-meta">
          <span>{entry.media_type}</span>
          <span>{mediaCategoryLabel(entry.category)}</span>
          {date ? <time dateTime={entry.event_date ?? undefined}>{date}</time> : null}
        </div>
        <h2><Link href={`/media/${entry.slug}`}>{entry.title}</Link></h2>
        {entry.excerpt ? <p>{entry.excerpt}</p> : null}
        <Link className="text-link" href={`/media/${entry.slug}`}>View Media</Link>
      </div>
    </article>
  );
}
