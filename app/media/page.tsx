import type { Metadata } from "next";
import { MediaPhoto } from "./MediaPhoto";
import Link from "next/link";
import { getPublishedMediaEntries } from "../../lib/media-data";
import { mediaCategories } from "../../lib/media-types";
import { isMediaCategory } from "../../lib/media-validation";
import styles from "./media-archive.module.css";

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
  const listingResult = await getPublishedMediaEntries({ category: category === "all" ? undefined : category, search, page, pageSize: 12 });
  const { entries, count } = listingResult.data;
  const totalPages = Math.max(1, Math.ceil(count / 12));
  const currentHref = filterHref(category, search);

  return (
    <div className="media-center-page">
      <section className={`page-shell ${styles.archive}`} aria-labelledby="explore-media-title">
        <h1 id="explore-media-title">Explore My Media</h1>
        <nav className="media-filter-nav" aria-label="Filter media by category">
          {[{ id: "all", label: "All" }, ...mediaCategories].map((item) => <Link className={category === item.id ? "active" : ""} href={filterHref(item.id, search)} key={item.id} aria-current={category === item.id ? "page" : undefined}>{item.label}</Link>)}
        </nav>
        <form className="media-search" action="/media" method="get" role="search">
          {category !== "all" ? <input type="hidden" name="category" value={category} /> : null}
          <label htmlFor="media-search">Search media</label>
          <div><input id="media-search" name="q" type="search" defaultValue={search} placeholder="Search title, repertoire, or story" /><button type="submit">Search</button></div>
        </form>
        {entries.length ? (
          <ul className={styles.grid} aria-label="Media gallery">
            {entries.map((entry) => (
              <li key={entry.id}>
                <Link className={`${styles.tile} media-center-card-image`} href={`/media/${entry.slug}`} aria-label={entry.title}>
                  <MediaPhoto src={entry.cover_image_url} alt={entry.cover_image_alt || entry.title} sizes="(max-width: 700px) 33vw, (max-width: 1200px) 32vw, 400px" />
                </Link>
              </li>
            ))}
          </ul>
        ) : <div className="media-center-empty"><p>{listingResult.state === "ready" ? "More moments from my musical journey will be shared here soon." : "Media is temporarily unavailable. Please try again later."}</p></div>}
        {totalPages > 1 ? <nav className="media-pagination" aria-label="Media pages">{page > 1 ? <Link href={`${currentHref}${currentHref.includes("?") ? "&" : "?"}page=${page - 1}`}>Previous</Link> : <span />}<span>Page {page} of {totalPages}</span>{page < totalPages ? <Link href={`${currentHref}${currentHref.includes("?") ? "&" : "?"}page=${page + 1}`}>Next</Link> : <span />}</nav> : null}
      </section>
    </div>
  );
}
