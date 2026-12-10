/* eslint-disable @next/next/no-img-element -- Admin previews use local object URLs or authenticated image delivery. */
import { useEffect, useRef, useState } from "react";
import type { MediaGalleryImage } from "../../../lib/media-types";
import { MEDIA_IMAGE_ACCEPT } from "../../../lib/media-validation";

export function PhotoPicker({ label, multiple = false, disabled, compact = false, onSelect }: {
  label: string;
  multiple?: boolean;
  disabled: boolean;
  compact?: boolean;
  onSelect: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const dragDepth = useRef(0);
  return (
    <div
      className={compact ? "media-photo-picker-compact" : "media-photo-picker"}
      data-drag-over={over && !disabled}
      onDragEnter={(event) => {
        if (compact || !event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        dragDepth.current++;
        if (!disabled) setOver(true);
      }}
      onDragOver={(event) => {
        if (compact || !event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = disabled ? "none" : "copy";
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setOver(false);
      }}
      onDrop={(event) => {
        if (compact || !event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        dragDepth.current = 0;
        setOver(false);
        if (!disabled) onSelect(Array.from(event.dataTransfer.files));
      }}
    >
      <input ref={input} type="file" hidden accept={MEDIA_IMAGE_ACCEPT} multiple={multiple} disabled={disabled}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) onSelect(files);
        }}
      />
      <button type="button" disabled={disabled} onClick={() => input.current?.click()}>{label}</button>
      {!compact && <span>or drop {multiple ? "photos" : "one photo"} here</span>}
    </div>
  );
}

export function GalleryPhotos({ images, disabled, source, onMove, onEdit, onRemove, onReplace }: {
  images: MediaGalleryImage[];
  disabled: boolean;
  source: (image: MediaGalleryImage) => string;
  onMove: (from: string, to: string) => void;
  onEdit: (id: string, change: { alt_text?: string; caption?: string }) => void;
  onRemove: (image: MediaGalleryImage) => void;
  onReplace: (files: File[], image: MediaGalleryImage) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<{ from: string; over: string } | null>(null);

  function targetAt(x: number, y: number) {
    const card = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-gallery-photo]");
    return card && list.current?.contains(card) ? card.dataset.galleryPhoto : undefined;
  }

  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging || disabled) return;
    let frame: number;
    const scrollAtEdge = () => {
      const point = pointer.current;
      if (point) {
        const edge = 64;
        const direction = point.y < edge ? -1 : point.y > window.innerHeight - edge ? 1 : 0;
        if (direction) {
          window.scrollBy({ top: direction * 12, behavior: "instant" });
          const over = targetAt(point.x, point.y) ?? "";
          setDrag((current) => current && current.over !== over ? { ...current, over } : current);
        }
      }
      frame = window.requestAnimationFrame(scrollAtEdge);
    };
    frame = window.requestAnimationFrame(scrollAtEdge);
    return () => window.cancelAnimationFrame(frame);
  }, [dragging, disabled]);

  return (
    <div ref={list} className="media-admin-gallery">
      {images.map((image, index) => (
        <article key={image.id} data-gallery-photo={image.id} data-drop-target={drag?.over === image.id}>
          <img src={source(image)} alt={image.alt_text || ""} draggable={false} />
          <label>Alt text<input value={image.alt_text ?? ""} onChange={(event) => onEdit(image.id, { alt_text: event.target.value })} /></label>
          <label>Caption<input value={image.caption ?? ""} onChange={(event) => onEdit(image.id, { caption: event.target.value })} /></label>
          <div className="media-gallery-actions">
            <button type="button" className="media-gallery-handle" disabled={disabled || images.length < 2}
              aria-label={`Drag photo ${index + 1} to reorder. Use the move buttons for keyboard control.`}
              onPointerDown={(event) => {
                if (!event.isPrimary || event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                setDrag({ from: image.id, over: image.id });
              }}
              onPointerMove={(event) => {
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                pointer.current = { x: event.clientX, y: event.clientY };
                setDrag({ from: image.id, over: targetAt(event.clientX, event.clientY) ?? "" });
              }}
              onPointerUp={(event) => {
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                const target = targetAt(event.clientX, event.clientY);
                if (target) onMove(image.id, target);
                setDrag(null);
              }}
              onLostPointerCapture={() => {
                pointer.current = null;
                setDrag(null);
              }}
            >↕ Drag</button>
            <button type="button" disabled={disabled || index === 0} aria-label={`Move photo ${index + 1} up`}
              onClick={() => onMove(image.id, images[index - 1].id)}>↑</button>
            <button type="button" disabled={disabled || index === images.length - 1} aria-label={`Move photo ${index + 1} down`}
              onClick={() => onMove(image.id, images[index + 1].id)}>↓</button>
            <PhotoPicker compact label="Replace" disabled={disabled} onSelect={(files) => onReplace(files, image)} />
            <button type="button" className="admin-danger-button" disabled={disabled} onClick={() => onRemove(image)}>Remove</button>
          </div>
        </article>
      ))}
    </div>
  );
}
