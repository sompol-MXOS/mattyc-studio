import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { isAdminAuthenticated } from "../../../../../lib/admin-auth";
import { getAdminMediaEntry } from "../../../../../lib/media-data";
import { MediaDetailView } from "../../../../media/MediaDetailView";

export const metadata: Metadata = { title: "Media Preview | MattYC Admin", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function MediaPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdminAuthenticated())) redirect("/admin/media");
  const { id } = await params;
  const entry = await getAdminMediaEntry(id);
  if (!entry) notFound();
  return <MediaDetailView entry={entry} preview />;
}
