import type { Metadata } from "next";
import { getAdminConfiguration, isAdminAuthenticated } from "../../../lib/admin-auth";
import { MediaAdminClient } from "./MediaAdminClient";

export const metadata: Metadata = { title: "Media Center Admin", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function MediaAdminPage() {
  const [authenticated, configuration] = await Promise.all([isAdminAuthenticated(), Promise.resolve(getAdminConfiguration())]);
  return <MediaAdminClient initialAuthenticated={authenticated} configured={configuration.configured} />;
}
