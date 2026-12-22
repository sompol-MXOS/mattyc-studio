import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";
import { getPublishedMediaEntries } from "../../lib/media-data";
import { mediaCategoryLabel, type MediaEntry } from "../../lib/media-types";
import { MediaPhoto } from "../media/MediaPhoto";
import { formatMediaDate } from "../media/MediaCard";
import styles from "./journey.module.css";

export const metadata: Metadata = {
  title: "My Journey | MattYC.studio",
  description: "The performances, competitions, and creative milestones shaping my musical journey.",
};

export const revalidate = 60;

type JourneyPageProps = { searchParams: Promise<{ page?: string }> };

function timelineHref(page: number) {
  return `${page === 1 ? "/journey" : `/journey?page=${page}`}#journey-timeline`;
}

function groupByYear(entries: MediaEntry[]) {
  const years = new Map<string, MediaEntry[]>();
  for (const entry of entries) {
    if (!entry.event_date) continue;
    const year = entry.event_date.slice(0, 4);
    const group = years.get(year) ?? [];
    group.push(entry);
    years.set(year, group);
  }
  return [...years.entries()];
}

export default async function JourneyPage({ searchParams }: JourneyPageProps) {
  const params = await searchParams;
  const requestedPage = Number(params.page ?? 1);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage <= 100000 ? requestedPage : 1;
  const pageSize = 12;
  const result = await getPublishedMediaEntries({ timeline: true, page, pageSize });
  const { entries, count } = result.data;
  const years = groupByYear(entries);
  const totalPages = Math.max(1, Math.ceil(count / pageSize));
  return (
    <>
      <section className="page-photo-hero journey-hero">
        <Image
          src="/images/matt/journey.jpg"
          alt="Matt.YC on stage during a performance"
          fill
          priority
          sizes="100vw"
          className="page-hero-image"
        />
        <div className="page-hero-overlay">
          <p className="eyebrow">Journey</p>
          <h1>My Journey.</h1>
          <p>
            I want this page to remember the work: the stages, the practice, the mistakes,
            and the moments that keep pushing me forward.
          </p>
        </div>
      </section>

      <section className="page-shell after-photo-hero">
        <section className={styles.timeline} id="journey-timeline" aria-labelledby="journey-timeline-title">
          <header className={styles.heading}>
            <h2 id="journey-timeline-title">Moments that shaped me.</h2>
            <Link className="text-link" href="/media">Explore all media</Link>
          </header>
          {years.length ? years.map(([year, milestones]) => (
            <section className={styles.yearGroup} key={year} aria-labelledby={`journey-year-${year}`}>
              <h3 className={styles.year} id={`journey-year-${year}`}>{year}</h3>
              <ol className={styles.milestones}>
                {milestones.map((entry) => (
                  <li className={styles.milestone} key={entry.id}>
                    <div className={styles.marker} aria-hidden="true" />
                    <article className={styles.card}>
                      {entry.cover_image_url ? (
                        <Link className={styles.photo} href={`/media/${entry.slug}`}>
                          <MediaPhoto src={entry.cover_image_url} alt={entry.cover_image_alt || entry.title} sizes="(max-width: 680px) 90vw, (max-width: 900px) 36vw, 260px" />
                        </Link>
                      ) : null}
                      <div className={styles.copy}>
                        <div className="media-center-meta">
                          <time dateTime={entry.event_date ?? undefined}>{formatMediaDate(entry.event_date)}</time>
                          <span>{mediaCategoryLabel(entry.category)}</span>
                        </div>
                        <h4><Link href={`/media/${entry.slug}`}>{entry.title}</Link></h4>
                        {entry.location ? <p className={styles.location}>{entry.location}</p> : null}
                        {entry.excerpt ? <p className={styles.excerpt}>{entry.excerpt}</p> : null}
                        <Link className="text-link" href={`/media/${entry.slug}`} aria-label={`View media: ${entry.title}`}>View media</Link>
                      </div>
                    </article>
                  </li>
                ))}
              </ol>
            </section>
          )) : (
            <div className={styles.empty}>
              <p>{result.state !== "ready" ? "My timeline is temporarily unavailable. Please try again later." : page > 1 ? "There are no milestones on this page." : "More moments from my journey will be shared here soon."}</p>
              {page > 1 && result.state === "ready" ? <Link className="text-link" href={timelineHref(1)}>Back to the latest milestones</Link> : null}
            </div>
          )}
          {totalPages > 1 && page <= totalPages ? (
            <nav className="media-pagination" aria-label="Journey timeline pages">
              {page > 1 ? <Link href={timelineHref(page - 1)}>Newer</Link> : <span />}
              <span>Page {page} of {totalPages}</span>
              {page < totalPages ? <Link href={timelineHref(page + 1)}>Older</Link> : <span />}
            </nav>
          ) : null}
        </section>
        <p className="large-note">
          I am building this slowly. Not as a final resume, but as an archive of becoming more
          serious, more curious, and more honest with the work.
        </p>
        <Link
          className="road-to-cliburn"
          href="/journey/road-to-2027-van-cliburn"
          aria-labelledby="road-to-cliburn-title"
        >
          <Image
            src="/images/matt_px0909.jpg"
            alt="MATT PX-0909 Journey to the Arctic poster"
            fill
            sizes="100vw"
            className="road-to-cliburn-image"
          />
          <div className="road-to-cliburn-copy">
            <p className="eyebrow">Road to Van Cliburn</p>
            <h2 id="road-to-cliburn-title">ROAD TO VAN CLIBURN</h2>
            <p className="road-to-cliburn-statement">
              I know this is an impossible mission,
              <br />
              but I will because I believe.
            </p>
            <p>A long preparation toward the 2027 Van Cliburn Junior Competition.</p>
          </div>
        </Link>
      </section>
    </>
  );
}
