import type { Metadata } from "next";
import { MediaPhoto } from "./MediaPhoto";
import { MediaLightbox } from "./MediaLightbox";
import Link from "next/link";
import { getFeaturedMediaEntry, getPublishedMediaEntries } from "../../lib/media-data";
import { mediaCategories, mediaCategoryLabel } from "../../lib/media-types";
import { isMediaCategory } from "../../lib/media-validation";
import { formatMediaDate, isVideoTile, MediaCard } from "./MediaCard";

export const metadata: Metadata = {
  title: "Media Center | MattYC.studio",
  description: "Performances, competitions, creative projects, and moments behind the scenes from MattYC.",
};

export const revalidate = 60;

type MediaPageProps = { searchParams: Promise<{ category?: string; q?: string; page?: string }> };

function filterHref(category: string, search: string) {
  const params = new URLSearchParams();
  if (category !== "all") params.set("category", category);
  if (search) params.set("q", search);
  const query = params.toString();
  return query ? `/media?${query}` : "/media";
}

export default async function MediaPage({ searchParams }: MediaPageProps) {
  const params = await searchParams;
  const category = isMediaCategory(params.category) ? params.category : "all";
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const page = Math.max(1, Number(params.page) || 1);
  const [featuredResult, listingResult] = await Promise.all([
    getFeaturedMediaEntry(),
    getPublishedMediaEntries({ category: category === "all" ? undefined : category, search, page, pageSize: 12 }),
  ]);
  const featured = featuredResult.data;
  const featuredVideo = featured && isVideoTile(featured);
  const { entries, count } = listingResult.data;
  const totalPages = Math.max(1, Math.ceil(count / 12));
  const currentHref = filterHref(category, search);

  return (
    <div className="media-center-page">
      <section className="page-shell media-center-intro">
        <p className="eyebrow">Media Center</p>
        <h1>Beyond the Music.</h1>
        <div><p>Every performance, every competition, and every moment behind the scenes is part of the artist I am becoming.</p><p>This is where I share the moments, experiences, and creative work that shape my musical journey.</p></div>
      </section>
      {featured ? (
        <section className="page-shell media-featured" aria-labelledby="featured-media-title">
          <p className="eyebrow">Featured Media</p>
          <article>
            {!featuredVideo && featured.cover_image_url ? (
              <MediaLightbox images={[{ id: featured.id, image_url: featured.cover_image_url, alt_text: featured.cover_image_alt || featured.title, caption: null }]}
                thumbnail={{ className: "media-featured-image", sizes: "(max-width: 1000px) 100vw, 65vw" }} />
            ) : (
              <Link className="media-featured-image" href={`/media/${featured.slug}`}>
                <MediaPhoto src={featured.cover_image_url} alt={featured.cover_image_alt || featured.title} sizes="(max-width: 1000px) 100vw, 65vw" />
                {featuredVideo ? <span className="media-play-mark" aria-label="Includes video">▶</span> : null}
              </Link>
            )}
            <div className="media-featured-copy">
              <div className="media-center-meta"><span>{featured.media_type}</span><span>{mediaCategoryLabel(featured.category)}</span>{featured.event_date ? <time dateTime={featured.event_date}>{formatMediaDate(featured.event_date)}</time> : null}</div>
              <h2 id="featured-media-title">{featured.title}</h2>
              {featured.excerpt ? <p>{featured.excerpt}</p> : null}
              <Link className="media-button" href={`/media/${featured.slug}`}>View Media</Link>
            </div>
          </article>
        </section>
      ) : null}
      <section className="page-shell media-explore" aria-labelledby="explore-media-title">
        <div className="media-explore-heading"><p className="eyebrow">Archive</p><h2 id="explore-media-title">Explore My Media</h2></div>
        <nav className="media-filter-nav" aria-label="Filter media by category">
          {[{ id: "all", label: "All" }, ...mediaCategories].map((item) => <Link className={category === item.id ? "active" : ""} href={filterHref(item.id, search)} key={item.id} aria-current={category === item.id ? "page" : undefined}>{item.label}</Link>)}
        </nav>
        <form className="media-search" action="/media" method="get" role="search">
          {category !== "all" ? <input type="hidden" name="category" value={category} /> : null}
          <label htmlFor="media-search">Search media</label>
          <div><input id="media-search" name="q" type="search" defaultValue={search} placeholder="Search title, repertoire, or story" /><button type="submit">Search</button></div>
        </form>
        {entries.length ? <div className="media-center-grid">{entries.map((entry) => <MediaCard entry={entry} key={entry.id} />)}</div> : <div className="media-center-empty"><p>{listingResult.state === "ready" ? "More moments from my musical journey will be shared here soon." : "Media is temporarily unavailable. Please try again later."}</p></div>}
        {totalPages > 1 ? <nav className="media-pagination" aria-label="Media pages">{page > 1 ? <Link href={`${currentHref}${currentHref.includes("?") ? "&" : "?"}page=${page - 1}`}>Previous</Link> : <span />}<span>Page {page} of {totalPages}</span>{page < totalPages ? <Link href={`${currentHref}${currentHref.includes("?") ? "&" : "?"}page=${page + 1}`}>Next</Link> : <span />}</nav> : null}
      </section>
    </div>
  );
}
