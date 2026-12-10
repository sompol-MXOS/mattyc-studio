import Link from "next/link";

export default function MediaNotFound() {
  return <section className="page-shell media-not-found"><p className="eyebrow">Media Center</p><h1>This media entry is not available.</h1><p>It may be unpublished, archived, or the address may have changed.</p><Link className="text-link" href="/media">Back to Media</Link></section>;
}
