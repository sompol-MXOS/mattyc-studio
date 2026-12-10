"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { MediaGalleryImage } from "../../lib/media-types";
import { MediaPhoto } from "./MediaPhoto";

type LightboxImage = Pick<MediaGalleryImage, "id" | "alt_text" | "caption"> & { image_url: string | null };

export function MediaLightbox({ images, thumbnail }: {
  images: LightboxImage[];
  thumbnail?: { className: string; sizes: string };
}) {
  const [active, setActive] = useState<number | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const open = active !== null;

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActive(null);
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        const direction = event.key === "ArrowRight" ? 1 : -1;
        setActive((current) => current === null ? null : (current + direction + images.length) % images.length);
      }
      if (event.key === "Tab") {
        const buttons = dialogRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
        if (!buttons?.length) return;
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (!dialogRef.current?.contains(document.activeElement) || document.activeElement === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      triggerRef.current?.focus();
    };
  }, [open, images.length]);

  if (!images.length) return null;
  return (
    <>
      {thumbnail ? (
        <button type="button" className={thumbnail.className} aria-haspopup="dialog"
          onClick={(event) => { triggerRef.current = event.currentTarget; setActive(0); }}>
          <MediaPhoto src={images[0].image_url} alt={images[0].alt_text || "Enlarge photograph"} sizes={thumbnail.sizes} />
        </button>
      ) : <div className="media-detail-gallery">
        {images.map((image, index) => (
          <figure key={image.id}>
            <button
              type="button"
              onClick={(event) => { triggerRef.current = event.currentTarget; setActive(index); }}
            >
              <MediaPhoto src={image.image_url} alt={image.alt_text || image.caption || "Media gallery photograph"} />
            </button>
            {image.caption ? <figcaption>{image.caption}</figcaption> : null}
          </figure>
        ))}
      </div>}
      {active !== null ? createPortal(
        <div ref={dialogRef} className={images.length === 1 ? "media-lightbox media-lightbox-single" : "media-lightbox"} role="dialog" aria-modal="true" aria-label="Photograph viewer">
          <button ref={closeRef} className="media-lightbox-close" type="button" onClick={() => setActive(null)} aria-label="Close photograph">×</button>
          {images.length > 1 ? <button className="media-lightbox-previous" type="button" onClick={() => setActive((active - 1 + images.length) % images.length)} aria-label="Previous photograph">←</button> : null}
          <figure>
            <MediaPhoto src={images[active].image_url} alt={images[active].alt_text || images[active].caption || "Media gallery photograph"} />
            {images[active].caption ? <figcaption>{images[active].caption}</figcaption> : null}
          </figure>
          {images.length > 1 ? <button className="media-lightbox-next" type="button" onClick={() => setActive((active + 1) % images.length)} aria-label="Next photograph">→</button> : null}
        </div>, document.body
      ) : null}
    </>
  );
}
