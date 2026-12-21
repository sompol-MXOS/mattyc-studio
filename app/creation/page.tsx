import type { Metadata } from "next";
import Link from "next/link";
import { getStudioSnapshot } from "../../lib/studio-content";
import { creationAreas } from "../data";

export const metadata: Metadata = {
  title: "Creation | MattYC.studio",
  description:
    "What Matt creates, explores, documents, and shares beyond interpreting existing repertoire.",
};

export const revalidate = 60;

function countLabel(count: number | null, singular: string, plural: string) {
  if (count === null) return null;
  return `${count} ${count === 1 ? singular : plural}`;
}

function LongArrow() {
  return (
    <svg className="creation-section-arrow" viewBox="0 0 52 20" aria-hidden="true">
      <path d="M1 10h47M40 2l8 8-8 8" />
    </svg>
  );
}

export default async function CreationPage() {
  const { data } = await getStudioSnapshot();
  const seriesTitle = data.featuredSeries?.title ?? "Hanon A-Day";
  const episodeCount = countLabel(data.episodeCount, "episode", "episodes");
  const workCount = countLabel(data.originalWorkCount, "work", "works");

  const sections = [
    {
      number: "01",
      eyebrow: "Learn / test / share",
      title: "Educational Series by MattYC",
      description:
        "Ideas from my practice room—explored, tested, and shared as part of my own learning process.",
      meta: [seriesTitle, episodeCount].filter(Boolean).join(" / "),
      href: "/creation/educational-series",
      cta: "Watch the series",
      image:
        data.educationalProject?.cover_image_url ?? "/images/studio/practice-room.jpg",
      alt:
        data.educationalProject?.cover_image_alt ??
        "Hands practicing piano beside an open score in a sunlit room",
    },
    {
      number: "02",
      eyebrow: "Compose / experiment / discover",
      title: "Originals & Experiments",
      description:
        "From playing music to making music through small original ideas, sound, and technology.",
      meta: ["Chrome Music Lab", workCount].filter(Boolean).join(" / "),
      href: "/creation/originals",
      cta: "Explore originals",
      image:
        data.originalsProject?.cover_image_url ?? "/images/studio/music-creation.jpg",
      alt:
        data.originalsProject?.cover_image_alt ??
        "Hands creating music with a keyboard and laptop in a warm studio",
    },
  ];

  return (
    <>
      <section className="page-photo-hero creation-hero">
        <img
          className="page-hero-image"
          src="/images/matt-creation.jpg"
          alt="Matt creating music at a keyboard"
        />
        <div className="page-hero-overlay">
          <p className="eyebrow">Creation</p>
          <h1>Creation is where I want to keep exploring.</h1>
          <p>
            I am interested in the space after practice: original music, voice, production, band
            ideas, AI tools, sound for games, and the next experiment that does not have a name yet.
          </p>
        </div>
      </section>

      <section className="page-shell creation-page after-photo-hero">
        <div className="split-note">
          <p>Classical piano gives me the discipline. Creation gives me the questions.</p>
          <ul>
            {creationAreas.map((area) => (
              <li key={area}>{area}</li>
            ))}
          </ul>
        </div>
        <div className="signal-strip" aria-label="Abstract studio signal placeholder" />

        <section className="creation-hub" aria-labelledby="creation-hub-title">
          <div className="creation-hub-intro">
            <p className="eyebrow">Inside creation</p>
            <h2 id="creation-hub-title">What I make, explore, document, and share.</h2>
          </div>

          <div className="creation-hub-list">
            {sections.map((section) => (
              <article className="creation-section" key={section.number}>
                <span className="creation-section-number">{section.number}</span>
                <p className="eyebrow creation-section-eyebrow">{section.eyebrow}</p>
                <Link
                  className="creation-section-image-link"
                  href={section.href}
                  aria-label={`${section.cta}: ${section.title}`}
                >
                  {/* Project covers may be local fallbacks or admin-managed Supabase URLs. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={section.image} alt={section.alt} />
                </Link>
                <div className="creation-section-copy">
                  <h3>{section.title}</h3>
                  <p className="creation-section-description">{section.description}</p>
                  <p className="creation-hub-current">{section.meta}</p>
                  <Link className="creation-section-cta" href={section.href}>
                    <span>{section.cta}</span>
                    <LongArrow />
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>
      </section>
    </>
  );
}
