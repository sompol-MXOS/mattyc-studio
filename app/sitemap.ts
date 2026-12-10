import type { MetadataRoute } from "next";
import { getPublishedMediaEntries } from "../lib/media-data";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://mattyc.studio";
  const staticPaths = ["", "/journey", "/journey/road-to-2027-van-cliburn", "/classical", "/creation", "/creation/educational-series", "/creation/originals", "/media", "/sponsors", "/contact"];
  const firstPage = await getPublishedMediaEntries({ page: 1, pageSize: 24 });
  const pageCount = Math.ceil(firstPage.data.count / 24);
  const remainingPages = pageCount > 1
    ? await Promise.all(Array.from({ length: pageCount - 1 }, (_, index) => getPublishedMediaEntries({ page: index + 2, pageSize: 24 })))
    : [];
  const mediaEntries = [firstPage, ...remainingPages].flatMap((result) => result.data.entries);
  return [
    ...staticPaths.map((path) => ({ url: `${baseUrl}${path}`, changeFrequency: "weekly" as const, priority: path === "" ? 1 : 0.7 })),
    ...mediaEntries.map((entry) => ({ url: `${baseUrl}/media/${entry.slug}`, lastModified: entry.updated_at, changeFrequency: "monthly" as const, priority: 0.6 })),
  ];
}
