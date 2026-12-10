import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublishedMediaBySlug, getRelatedMedia } from "../../../lib/media-data";
import { MediaDetailView } from "../MediaDetailView";
import Link from "next/link";

export const revalidate = 60;
type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const result = await getPublishedMediaBySlug(slug);
  if (!result.data) return { title: result.state === "ready" ? "Media Not Found | MattYC.studio" : "Media Unavailable | MattYC.studio", robots: { index: false } };
  const entry = result.data;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://mattyc.studio";
  const description = entry.excerpt || entry.description?.slice(0, 160) || `Explore ${entry.title} in the MattYC Media Center.`;
  return { title: `${entry.title} | MattYC Media`, description, alternates: { canonical: `${siteUrl}/media/${entry.slug}` }, openGraph: { title: entry.title, description, url: `${siteUrl}/media/${entry.slug}`, type: "article", images: entry.cover_image_url ? [{ url: `${siteUrl}${entry.cover_image_url}`, alt: entry.cover_image_alt || entry.title }] : undefined } };
}

export default async function MediaDetailPage({ params }: Props) {
  const { slug } = await params;
  const result = await getPublishedMediaBySlug(slug);
  if (result.state !== "ready") return (
    <section className="page-shell media-not-found">
      <h1>Media is temporarily unavailable.</h1>
      <p>Please try again later.</p>
      <Link className="text-link" href="/media">Back to Media</Link>
    </section>
  );
  if (!result.data) notFound();
  const related = await getRelatedMedia(result.data);
  return <MediaDetailView entry={result.data} related={related} />;
}
