import { MediaPhoto } from "./MediaPhoto";
import Link from "next/link";
import { mediaCategoryLabel, type MediaEntry, type MediaEntryDetail } from "../../lib/media-types";
import { extractYouTubeId, isTikTokLink, isYouTubeShort } from "../../lib/media-validation";
import { MediaCard, formatMediaDate } from "./MediaCard";
import { MediaLightbox } from "./MediaLightbox";
import { YouTubePlayer } from "./YouTubePlayer";

export function MediaDetailView({ entry, related = [], preview = false }: { entry: MediaEntryDetail; related?: MediaEntry[]; preview?: boolean }) {
  const videoId = extractYouTubeId(entry.youtube_url);
  const externalVideo = isTikTokLink(entry.external_url) || Boolean(extractYouTubeId(entry.external_url));
  const videoLinks = entry.links.filter((link) => isTikTokLink(link.url) || extractYouTubeId(link.url));
  const otherLinks = entry.links.filter((link) => !videoLinks.includes(link));
  const externalLabel = entry.external_label || (isTikTokLink(entry.external_url) ? "Watch on TikTok" : "Watch on YouTube");
  return (
    <article className="media-detail-page">
      {preview ? <div className="media-preview-banner">Admin preview — this entry is not publicly visible unless published.</div> : null}
      <header className="page-shell media-detail-header">
        <Link className="media-back-link" href={preview ? "/admin/media" : "/media"}>← Back to {preview ? "Media Admin" : "Media"}</Link>
        <div className="media-center-meta"><span>{entry.media_type}</span><span>{mediaCategoryLabel(entry.category)}</span>{entry.event_date ? <time dateTime={entry.event_date}>{formatMediaDate(entry.event_date)}</time> : null}</div>
        <h1>{entry.title}</h1>
        {entry.excerpt ? <p>{entry.excerpt}</p> : null}
        {(entry.location || entry.event_date) ? <dl className="media-event-details">{entry.event_date ? <div><dt>Date</dt><dd>{formatMediaDate(entry.event_date)}</dd></div> : null}{entry.location ? <div><dt>Location</dt><dd>{entry.location}</dd></div> : null}</dl> : null}
      </header>
      {entry.cover_image_url ? (
        <MediaLightbox images={[{ id: entry.id, image_url: entry.cover_image_url, alt_text: entry.cover_image_alt || entry.title, caption: null }]}
          thumbnail={{ className: "page-shell media-detail-cover", sizes: "100vw" }} />
      ) : entry.cover_storage_path ? <div className="page-shell media-detail-cover"><MediaPhoto src={null} alt={entry.title} sizes="100vw" /></div> : null}
      <div className="page-shell media-detail-content">
        {entry.description ? <section className="media-detail-story"><p className="eyebrow">The Story</p>{entry.description.split(/\n\s*\n/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</section> : null}
        {videoId || externalVideo || videoLinks.length ? (
          <section className="media-detail-section media-watch">
            <p className="eyebrow">Watch</p>
            {videoId ? <YouTubePlayer videoId={videoId} title={entry.title} vertical={isYouTubeShort(entry.youtube_url)} /> : null}
            {externalVideo && entry.external_url ? <a href={entry.external_url} target="_blank" rel="noreferrer">{externalLabel}</a> : null}
            {videoLinks.map((link) => <a href={link.url} target="_blank" rel="noreferrer" key={link.id}>{link.label || (isTikTokLink(link.url) ? "Watch on TikTok" : "Watch on YouTube")}</a>)}
          </section>
        ) : null}
        {entry.gallery.length ? <section className="media-detail-section"><p className="eyebrow">Photo Gallery</p><MediaLightbox images={entry.gallery} /></section> : null}
        {entry.repertoire ? <section className="media-detail-section media-repertoire"><p className="eyebrow">Repertoire</p>{entry.repertoire.split(/\n+/).map((line, index) => <p key={index}>{line}</p>)}</section> : null}
        {((entry.external_url && !externalVideo) || otherLinks.length) ? <section className="media-detail-section media-related-links"><p className="eyebrow">Listen, Read &amp; Explore</p><div>{entry.external_url && !externalVideo ? <a href={entry.external_url} target="_blank" rel="noreferrer">{entry.external_label || "External media"}</a> : null}{otherLinks.map((link) => <a href={link.url} target="_blank" rel="noreferrer" key={link.id}>{link.label || link.platform}</a>)}</div></section> : null}
      </div>
      {related.length ? <section className="page-shell media-related"><p className="eyebrow">Related Media</p><h2>Continue Exploring</h2><div className="media-center-grid">{related.map((item) => <MediaCard entry={item} key={item.id} />)}</div></section> : null}
    </article>
  );
}
