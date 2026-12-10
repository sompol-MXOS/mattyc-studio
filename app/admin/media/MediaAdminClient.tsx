/* eslint-disable @next/next/no-img-element -- Draft images require the browser's private admin cookie; Next's optimizer does not forward it. */
"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  mediaCategories,
  mediaLinkPlatforms,
  mediaTypes,
  type MediaEntry,
  type MediaEntryDetail,
  type MediaGalleryImage,
  type MediaEntryLink,
} from "../../../lib/media-types";
import { formatMediaFileSize, prepareMediaImage, validateMediaImageSource } from "../../../lib/client-media-image";
import { mediaSlugify } from "../../../lib/media-validation";
import { GalleryPhotos, PhotoPicker } from "./MediaPhotoControls";
import { moveGalleryPhoto } from "../../../lib/client-media-gallery";

type MediaForm = {
  id: string; title: string; slug: string; category: string; media_type: string;
  excerpt: string; description: string; cover_image_url: string; cover_storage_path: string;
  cover_image_alt: string; youtube_url: string; external_url: string; external_label: string;
  event_date: string; location: string; repertoire: string; is_featured: boolean;
  is_published: boolean; is_archived: boolean; display_order: string; published_at: string; updated_at: string;
};

type UploadJob = {
  id: string;
  kind: "cover" | "gallery";
  name: string;
  originalBytes: number;
  optimizedBytes?: number;
  status: "queued" | "preparing" | "uploading" | "processing" | "success" | "error";
  progress: number;
  error?: string;
  preview?: string;
  path?: string;
  fileKey?: string;
  file?: File;
};

const uploadStatuses = {
  queued: "Waiting", preparing: "Preparing photo", uploading: "Uploading",
  processing: "Processing on server", success: "Uploaded", error: "Failed",
};

const emptyForm: MediaForm = {
  id: "", title: "", slug: "", category: "performances", media_type: "Photo", excerpt: "",
  description: "", cover_image_url: "", cover_storage_path: "", cover_image_alt: "", youtube_url: "",
  external_url: "", external_label: "", event_date: "", location: "", repertoire: "",
  is_featured: false, is_published: false, is_archived: false, display_order: "", published_at: "", updated_at: "",
};

function formFromEntry(entry: MediaEntry): MediaForm {
  return { id: entry.id, title: entry.title, slug: entry.slug, category: entry.category, media_type: entry.media_type,
    excerpt: entry.excerpt ?? "", description: entry.description ?? "", cover_image_url: entry.cover_image_url ?? "",
    cover_storage_path: entry.cover_storage_path ?? "", cover_image_alt: entry.cover_image_alt ?? "",
    youtube_url: entry.youtube_url ?? "", external_url: entry.external_url ?? "", external_label: entry.external_label ?? "",
    event_date: entry.event_date ?? "", location: entry.location ?? "", repertoire: entry.repertoire ?? "",
    is_featured: entry.is_featured, is_published: entry.is_published, is_archived: entry.is_archived,
    display_order: entry.display_order === null ? "" : String(entry.display_order), published_at: entry.published_at ?? "", updated_at: entry.updated_at };
}

async function responseJson<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || "The request could not be completed.");
  return payload;
}

function uploadImage(file: File, entryId: string, kind: "cover" | "gallery", progress: (value: number) => void) {
  return new Promise<{ path: string; url: string }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const data = new FormData(); data.set("file", file); data.set("entryId", entryId); data.set("kind", kind);
    xhr.open("POST", "/api/admin/media/upload");
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) progress(Math.round(event.loaded / event.total * 100)); };
    xhr.timeout = 90_000;
    xhr.onload = () => {
      if (xhr.status === 413) return reject(new Error("The prepared photo is too large. Try a smaller copy."));
      if (xhr.status === 401) return reject(new Error("Your session expired. Sign in again before uploading."));
      if (xhr.status === 400 && xhr.responseText.includes("decoded safely")) {
        return reject(new Error("The server couldn’t read this photo. Re-export it and try again."));
      }
      if (xhr.status < 200 || xhr.status >= 300) return reject(new Error("The server couldn’t save this photo. Try uploading it again."));
      try { resolve(JSON.parse(xhr.responseText)); }
      catch { reject(new Error("The server couldn’t confirm the upload. Try again.")); }
    };
    xhr.onerror = () => reject(new Error("The image upload was interrupted."));
    xhr.ontimeout = () => reject(new Error("The upload took too long. Check your connection and try again."));
    xhr.send(data);
  });
}

function UploadStatusList({ jobs }: { jobs: UploadJob[] }) {
  if (!jobs.length) return null;
  return <ul className="media-upload-status" aria-live="polite">{jobs.map((job) => (
    <li key={job.id} className={`media-upload-${job.status}`}>
      <div><strong>{job.name}</strong><span>{formatMediaFileSize(job.originalBytes)} original{job.optimizedBytes ? ` → ${formatMediaFileSize(job.optimizedBytes)} prepared` : ""}</span></div>
      {job.kind === "gallery" && job.preview && !job.path &&
        <img className="media-upload-thumbnail" src={job.preview} alt={`Preview of ${job.name}`} />}
      <div><span>{uploadStatuses[job.status]}</span><span>{job.progress}%</span></div>
      <progress aria-label={`Upload progress for ${job.name}`} max="100" value={job.progress}>{job.progress}%</progress>
      {job.error ? <p>{job.error}</p> : null}
    </li>
  ))}</ul>;
}

export function MediaAdminClient({ initialAuthenticated, configured }: { initialAuthenticated: boolean; configured: boolean }) {
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [passcode, setPasscode] = useState("");
  const [entries, setEntries] = useState<MediaEntry[]>([]);
  const [summary, setSummary] = useState({ total: 0, published: 0, drafts: 0, archived: 0 });
  const [page, setPage] = useState(1); const [libraryCount, setLibraryCount] = useState(0);
  const [form, setForm] = useState<MediaForm>(emptyForm);
  const [gallery, setGallery] = useState<MediaGalleryImage[]>([]);
  const [links, setLinks] = useState<MediaEntryLink[]>([]);
  const [search, setSearch] = useState(""); const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("all"); const [mediaType, setMediaType] = useState("all");
  const [loading, setLoading] = useState(initialAuthenticated); const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false); const [uploadJobs, setUploadJobs] = useState<UploadJob[]>([]);
  const [error, setError] = useState(""); const [success, setSuccess] = useState("");
  const [gateError, setGateError] = useState(""); const [dirty, setDirty] = useState(false);
  const createId = useRef<string | null>(null);
  const slugEdited = useRef(false);
  const operation = useRef(false);
  const previewUrls = useRef(new Set<string>());
  const mounted = useRef(false);
  const busy = uploading || saving;

  const loadEntries = useCallback(async () => {
    setLoading(true);
    try {
      const query = new URLSearchParams({ category, status, mediaType, page: String(page) }); if (search) query.set("search", search);
      const response = await fetch(`/api/admin/media?${query}`, { cache: "no-store" });
      if (response.status === 401) { setAuthenticated(false); return; }
      const payload = await responseJson<{ entries: MediaEntry[]; summary: typeof summary; count: number }>(response);
      setEntries(payload.entries); setSummary(payload.summary); setLibraryCount(payload.count);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to load media."); }
    finally { setLoading(false); }
  }, [category, mediaType, page, search, status]);

  useEffect(() => {
    if (!authenticated) return;
    const frame = window.requestAnimationFrame(() => void loadEntries());
    return () => window.cancelAnimationFrame(frame);
  }, [authenticated, loadEntries]);
  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    const warnOnLink = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.target || link.hasAttribute("download")) return;
      const destination = new URL(link.href, window.location.href);
      if (destination.origin !== window.location.origin) return;
      if (destination.pathname === location.pathname &&
          destination.search === location.search) return;
      if (operation.current || !window.confirm("Discard your unsaved Media Center changes?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", warnOnLink, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", warnOnLink, true);
    };
  }, [dirty, busy]);

  useEffect(() => {
    mounted.current = true;
    const urls = previewUrls.current;
    return () => {
      mounted.current = false;
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  function createPreview(file: File) {
    const url = URL.createObjectURL(file);
    previewUrls.current.add(url);
    return url;
  }

  function releasePreview(url?: string) {
    if (url && previewUrls.current.delete(url)) URL.revokeObjectURL(url);
  }

  function resetPhotos() {
    previewUrls.current.forEach(releasePreview);
    setUploadJobs([]);
  }

  function confirmDiscard() {
    return !operation.current && (!dirty || window.confirm("Discard your unsaved Media Center changes?"));
  }

  function update<K extends keyof MediaForm>(key: K, value: MediaForm[K]) { setForm((current) => ({ ...current, [key]: value })); setDirty(true); }
  function clearForm() {
    createId.current = null;
    slugEdited.current = false;
    resetPhotos();
    setForm(emptyForm); setGallery([]); setLinks([]); setDirty(false); setError(""); setSuccess("");
  }

  async function unlock(event: FormEvent) { event.preventDefault(); setGateError(""); try { await responseJson(await fetch("/api/admin/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passcode }) })); setPasscode(""); setAuthenticated(true); } catch (reason) { setGateError(reason instanceof Error ? reason.message : "Unable to sign in."); } }
  async function signOut() {
    if (!confirmDiscard()) return;
    operation.current = true;
    setSaving(true);
    try {
      await responseJson(await fetch("/api/admin/session", { method: "DELETE" }));
      clearForm();
      setAuthenticated(false);
    } catch {
      setError("Couldn’t sign out. Try again.");
    } finally {
      operation.current = false;
      setSaving(false);
    }
  }

  async function editEntry(id: string) {
    if (!confirmDiscard()) return;
    operation.current = true;
    setSaving(true);
    setError(""); setSuccess("");
    try { const payload = await responseJson<{ entry: MediaEntryDetail }>(await fetch(`/api/admin/media?id=${encodeURIComponent(id)}`, { cache: "no-store" })); resetPhotos(); setForm(formFromEntry(payload.entry)); setGallery(payload.entry.gallery); setLinks(payload.entry.links); setDirty(false); window.scrollTo({ top: 250, behavior: "smooth" }); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to load media entry."); }
    finally { operation.current = false; setSaving(false); }
  }

  async function save(nextForm = form, message = "Media entry saved.") {
    if (operation.current) return;
    operation.current = true;
    setSaving(true); setError(""); setSuccess("");
    try {
      const id = nextForm.id || (createId.current ??= crypto.randomUUID());
      const response = await fetch("/api/admin/media", { method: nextForm.id ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, data: nextForm, gallery, links }) });
      const payload = await responseJson<{ entry: MediaEntryDetail }>(response);
      createId.current = null;
      setForm(formFromEntry(payload.entry)); setGallery(payload.entry.gallery); setLinks(payload.entry.links);
      if (nextForm.id) resetPhotos();
      setDirty(false);
      setSuccess(message);
      const queued = nextForm.id ? [] : uploadJobs.filter((job) => job.file && job.preview);
      if (queued.length) {
        setUploading(true);
        try {
          await processPhotos(queued, payload.entry.id);
        } finally {
          setUploading(false);
        }
      }
      await loadEntries();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to save media."); return null; }
    finally { operation.current = false; setSaving(false); }
  }

  async function submit(event: FormEvent) { event.preventDefault(); await save(); }
  async function changeState(entry: MediaEntry, change: Partial<MediaForm>, message: string, confirmArchive = false) {
    if (operation.current || (entry.id === form.id && dirty)) return;
    if (confirmArchive && !window.confirm(`Archive “${entry.title}”? It will be removed from the public Media Center.`)) return;
    operation.current = true;
    setSaving(true);
    setError(""); setSuccess("");
    try { const detail = await responseJson<{ entry: MediaEntryDetail }>(await fetch(`/api/admin/media?id=${entry.id}`, { cache: "no-store" })); const next = { ...formFromEntry(detail.entry), ...change }; const response = await fetch("/api/admin/media", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: entry.id, data: next, gallery: detail.entry.gallery, links: detail.entry.links }) }); const result = await responseJson<{ entry: MediaEntryDetail }>(response); if (entry.id === form.id) { setForm(formFromEntry(result.entry)); setGallery(result.entry.gallery); setLinks(result.entry.links); } setSuccess(message); await loadEntries(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to update media."); } finally { operation.current = false; setSaving(false); }
  }

  function updateUploadJob(id: string, change: Partial<UploadJob>) {
    setUploadJobs((items) => items.map((item) => item.id === id ? { ...item, ...change } : item));
  }

  function retirePhoto(path: string) {
    if (!path) return;
    for (const job of uploadJobs) {
      if (job.path === path) releasePreview(job.preview);
    }
    setUploadJobs((items) => items.filter((job) => job.path !== path));
  }

  async function uploadPhotos(files: File[], kind: UploadJob["kind"], replacement?: MediaGalleryImage) {
    if (!files.length || operation.current) return;
    if ((kind === "cover" || replacement) && files.length !== 1) {
      setError("Choose one photo for this position.");
      return;
    }
    operation.current = true;
    setUploading(true);
    setError(""); setSuccess("");
    const jobs = files.map((source): UploadJob & { file: File } => {
      // Explorer can supply an empty or generic MIME type. Header validation still checks the bytes.
      const extension = source.name.split(".").pop()?.toLowerCase();
      const fallback = extension === "jpg" || extension === "jpeg" ? "image/jpeg"
        : extension === "png" || extension === "webp" ? `image/${extension}` : "";
      const file = fallback && (!source.type || source.type === "application/octet-stream")
        ? new File([source], source.name, { type: fallback, lastModified: source.lastModified }) : source;
      return {
        id: crypto.randomUUID(), kind, name: file.name, originalBytes: file.size,
        fileKey: JSON.stringify([file.name, file.size, file.lastModified, file.type]),
        status: "queued", progress: 0, file,
      };
    });
    const keep = (job: UploadJob) => job.kind !== kind || job.path || (kind === "gallery" && job.file);
    uploadJobs.filter((job) => !keep(job)).forEach((job) => releasePreview(job.preview));
    setUploadJobs((items) => [...items.filter(keep), ...jobs]);
    const existing = uploadJobs.filter((job) => job.kind === kind && keep(job) && (job.path || job.file));
    const seen = new Set(existing.map((job) => job.fileKey));
    const queuedCount = existing.filter((job) => job.file).length;
    const ready: UploadJob[] = [];

    try {
      // Validate headers before exposing source files to the thumbnail decoder.
      for (const job of jobs) {
        try {
          if (!replacement && seen.has(job.fileKey)) throw new Error("This photo is already in the upload selection.");
          if (kind === "gallery" && !replacement && gallery.length + ready.length + queuedCount >= 100) {
            throw new Error("The gallery can hold at most 100 photos.");
          }
          seen.add(job.fileKey);
          await validateMediaImageSource(job.file);
          if (!mounted.current) return;
          const preview = createPreview(job.file);
          updateUploadJob(job.id, { preview });
          ready.push({ ...job, preview });
        } catch (reason) {
          updateUploadJob(job.id, { file: undefined, status: "error", error: reason instanceof Error ? reason.message : "This photo couldn’t be opened." });
        }
      }
      if (!ready.length) return;
      if (form.id) await processPhotos(ready, form.id, replacement);
      else {
        setDirty(true);
        setSuccess("Photos are ready. Save as Draft to upload them.");
      }
    } finally {
      operation.current = false;
      setUploading(false);
    }
  }

  async function processPhotos(jobs: UploadJob[], entryId: string, replacement?: MediaGalleryImage) {
    let uploadedCount = 0;
    for (const { id, kind, file, preview: originalPreview } of jobs) {
      if (!mounted.current) return;
      if (!file || !originalPreview) continue;
      let preview = originalPreview;
      try {
        const prepared = await prepareMediaImage(file, (value) =>
          updateUploadJob(id, { status: "preparing", progress: Math.round(value * 0.4) }));
        if (!mounted.current) return;
        releasePreview(preview);
        preview = createPreview(prepared.file);
        updateUploadJob(id, { preview, optimizedBytes: prepared.optimizedBytes, status: "uploading", progress: 40 });
        const uploaded = await uploadImage(prepared.file, entryId, kind, (value) =>
          updateUploadJob(id, { status: value === 100 ? "processing" : "uploading", progress: 40 + Math.round(value * 0.59) }));
        if (!mounted.current) return;
        updateUploadJob(id, { file: undefined, status: "success", path: uploaded.path, progress: 100 });
        if (kind === "cover") {
          retirePhoto(form.cover_storage_path);
          setForm((current) => ({ ...current, cover_storage_path: uploaded.path, cover_image_url: uploaded.url }));
        } else if (replacement) {
          retirePhoto(replacement.storage_path);
          setGallery((items) => items.map((image) => image.id === replacement.id
            ? { ...image, storage_path: uploaded.path, image_url: uploaded.url } : image));
        } else {
          setGallery((items) => [...items, {
            id, media_entry_id: entryId, image_url: uploaded.url, storage_path: uploaded.path,
            alt_text: "", caption: "", display_order: items.length, created_at: new Date().toISOString(),
          }]);
        }
        uploadedCount++;
        setDirty(true);
      } catch (reason) {
        releasePreview(preview);
        updateUploadJob(id, { file: undefined, preview: undefined, status: "error", error: reason instanceof Error ? reason.message : "The upload failed. Try again." });
      }
    }
    if (uploadedCount) setSuccess(`${uploadedCount} photo${uploadedCount === 1 ? "" : "s"} uploaded. Save the entry to keep your changes.`);
  }

  function reorder(from: string, to: string) {
    if (operation.current) return;
    const reordered = moveGalleryPhoto(gallery, from, to);
    if (reordered === gallery) return;
    setGallery(reordered);
    setDirty(true);
  }

  const activeCover = uploadJobs.find((job) => job.kind === "cover" && job.preview && !job.path);
  const localPreview = (path: string) => uploadJobs.find((job) => job.path === path)?.preview;
  const coverSource = activeCover?.preview || localPreview(form.cover_storage_path) || form.cover_image_url;
  const filtered = entries;
  if (!authenticated) return <section className="admin-story-page admin-content-page"><div className="admin-story-gate"><p className="eyebrow">Internal</p><h1>Media Center Admin</h1><p className="admin-gate-copy">Manage media stories, galleries, videos, links, and publication.</p>{!configured ? <p className="admin-story-error">Server-side admin environment variables must be configured before sign-in.</p> : null}<form onSubmit={unlock} className="admin-story-passcode"><label htmlFor="media-admin-passcode">Passcode</label><input id="media-admin-passcode" type="password" value={passcode} onChange={(event) => setPasscode(event.target.value)} autoComplete="current-password" /><button type="submit">Enter</button>{gateError ? <p className="admin-story-error">{gateError}</p> : null}</form></div></section>;

  return (
    <section className="admin-content-page media-admin-page">
      <header className="admin-content-header"><div><p className="eyebrow">Internal / MattYC Studio</p><h1>Media Center</h1><p>Create, publish, feature, and archive artist media.</p></div><div className="admin-header-actions"><Link className="admin-secondary-button" href="/media" target="_blank">Public Media</Link><button className="admin-secondary-button" type="button" disabled={busy} onClick={signOut}>Sign out</button></div></header>
      <nav className="admin-content-nav" aria-label="Admin sections"><Link href="/admin/mattyc-content">Content Archive</Link><Link href="/admin/van-cliburn-story">Van Cliburn Journey</Link><Link className="active" href="/admin/media">Media Center</Link></nav>
      <main className="admin-content-shell">
        <div className="admin-content-messages" aria-live="polite">{success ? <p className="admin-story-success">{success}</p> : null}{error ? <p className="admin-story-error">{error}</p> : null}</div>
        <section className="media-admin-summary">{Object.entries(summary).map(([label, value]) => <div key={label}><span>{value}</span><p>{label}</p></div>)}</section>
        <div className="media-admin-toolbar"><button type="button" disabled={busy} onClick={() => { if (confirmDiscard()) clearForm(); }}>Create New Media</button><input aria-label="Search media" placeholder="Search title" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} /><select aria-label="Filter category" value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }}><option value="all">All categories</option>{mediaCategories.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}</select><select aria-label="Filter status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option value="all">All statuses</option><option value="published">Published</option><option value="draft">Drafts</option><option value="archived">Archived</option></select><select aria-label="Filter media type" value={mediaType} onChange={(event) => { setMediaType(event.target.value); setPage(1); }}><option value="all">All media types</option>{mediaTypes.map((item) => <option key={item}>{item}</option>)}</select></div>
        <div className="admin-content-workspace media-admin-workspace">
          <form className="admin-content-form media-admin-form" onSubmit={submit}>
            <fieldset className="media-editor-lock" disabled={busy}>
            <div className="admin-form-heading"><div><p className="eyebrow">Editor</p><h2>{form.id ? "Edit Media" : "Create Media"}</h2></div>{form.id ? <Link className="admin-text-button" href={`/admin/media/preview/${form.id}`} target="_blank">Preview</Link> : null}</div>
            <fieldset><legend>Basic Information</legend><label>Title<input required value={form.title} onChange={(event) => { const title = event.target.value; setForm((current) => ({ ...current, title, slug: current.id || slugEdited.current ? current.slug : mediaSlugify(title) })); setDirty(true); }} /></label><div className="admin-form-grid"><label>Slug<input required value={form.slug} onChange={(event) => { slugEdited.current = true; update("slug", mediaSlugify(event.target.value)); }} /></label><label>Category<select value={form.category} onChange={(event) => update("category", event.target.value)}>{mediaCategories.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}</select></label></div><div className="admin-form-grid"><label>Media type<select value={form.media_type} onChange={(event) => update("media_type", event.target.value)}>{mediaTypes.map((item) => <option key={item}>{item}</option>)}</select></label><label>Event date<input type="date" value={form.event_date} onChange={(event) => update("event_date", event.target.value)} /></label></div><label>Location<input value={form.location} onChange={(event) => update("location", event.target.value)} /></label></fieldset>
            <fieldset><legend>Story</legend><label>Short excerpt<textarea rows={3} value={form.excerpt} onChange={(event) => update("excerpt", event.target.value)} /></label><label>Full description<textarea rows={10} value={form.description} onChange={(event) => update("description", event.target.value)} /></label><label>Repertoire<textarea rows={5} value={form.repertoire} onChange={(event) => update("repertoire", event.target.value)} /></label></fieldset>
            <fieldset>
              <legend>Cover Photo</legend>
              {coverSource && <img className="media-admin-cover-preview" src={coverSource} alt={form.cover_image_alt || "Cover preview"} />}
              <PhotoPicker label={form.cover_storage_path ? "Replace cover photo" : "Browse for a cover photo"}
                disabled={busy} onSelect={(files) => void uploadPhotos(files, "cover")} />
              <p className="admin-story-muted">{form.id ? "JPEG, PNG or WebP. Photos are optimized automatically." : "Photos preview here and upload when you save the draft."}</p>
              <UploadStatusList jobs={uploadJobs.filter((job) => job.kind === "cover")} />
              <label>Alt text<input value={form.cover_image_alt} onChange={(event) => update("cover_image_alt", event.target.value)} /></label>
              {form.cover_storage_path && <button type="button" className="admin-danger-button" onClick={() => {
                retirePhoto(form.cover_storage_path);
                setForm((current) => ({ ...current, cover_storage_path: "", cover_image_url: "" }));
                setDirty(true);
              }}>Remove cover</button>}
            </fieldset>
            <fieldset>
              <legend>Photo Gallery</legend>
              <PhotoPicker label="Browse for gallery photos" multiple disabled={busy}
                onSelect={(files) => void uploadPhotos(files, "gallery")} />
              <p className="admin-story-muted">Drag a photo by its handle or use the arrow buttons to change its position.</p>
              <UploadStatusList jobs={uploadJobs.filter((job) => job.kind === "gallery")} />
              <GalleryPhotos images={gallery} disabled={busy}
                source={(image) => localPreview(image.storage_path) || image.image_url}
                onMove={reorder}
                onEdit={(id, change) => {
                  setGallery((items) => items.map((item) => item.id === id ? { ...item, ...change } : item));
                  setDirty(true);
                }}
                onRemove={(image) => {
                  retirePhoto(image.storage_path);
                  setGallery((items) => items.filter((item) => item.id !== image.id));
                  setDirty(true);
                }}
                onReplace={(files, image) => void uploadPhotos(files, "gallery", image)}
              />
            </fieldset>
            <fieldset><legend>Video and Related Links</legend><label>YouTube URL<input type="url" value={form.youtube_url} onChange={(event) => update("youtube_url", event.target.value)} /></label><div className="admin-form-grid"><label>External URL<input type="url" value={form.external_url} onChange={(event) => update("external_url", event.target.value)} /></label><label>External label<input value={form.external_label} onChange={(event) => update("external_label", event.target.value)} /></label></div>{links.map((link, index) => <div className="media-admin-link-row" key={link.id}><select value={link.platform} onChange={(event) => { setLinks((items) => items.map((item, i) => i === index ? { ...item, platform: event.target.value } : item)); setDirty(true); }}>{mediaLinkPlatforms.map((platform) => <option key={platform}>{platform}</option>)}</select><input placeholder="Label" value={link.label ?? ""} onChange={(event) => { setLinks((items) => items.map((item, i) => i === index ? { ...item, label: event.target.value } : item)); setDirty(true); }} /><input type="url" placeholder="https://" value={link.url} onChange={(event) => { setLinks((items) => items.map((item, i) => i === index ? { ...item, url: event.target.value } : item)); setDirty(true); }} /><button type="button" onClick={() => { setLinks((items) => items.filter((_, i) => i !== index)); setDirty(true); }}>Remove</button></div>)}<button type="button" onClick={() => { setLinks((items) => [...items, { id: `new-${Date.now()}`, media_entry_id: form.id, platform: "Other", label: "", url: "", display_order: links.length, created_at: new Date().toISOString() }]); setDirty(true); }}>Add link</button></fieldset>
            <fieldset><legend>Publication</legend><div className="admin-form-grid"><label>Display order<input type="number" min="0" value={form.display_order} onChange={(event) => update("display_order", event.target.value)} /></label><label className="admin-checkbox"><input type="checkbox" checked={form.is_featured} disabled={form.is_archived} onChange={(event) => update("is_featured", event.target.checked)} /> Featured media</label></div><p className="admin-story-muted">Drafts can be incomplete. Publishing requires a cover plus a story, video, link, or gallery image.</p></fieldset>
            <div className="admin-form-actions"><button type="submit" disabled={saving || uploading}>{saving ? "Saving…" : form.id ? "Save Changes" : "Save as Draft"}</button>{form.id && !form.is_archived ? <button type="button" onClick={() => void save({ ...form, is_published: !form.is_published, is_archived: false }, form.is_published ? "Media unpublished." : "Media published.")}>{form.is_published ? "Unpublish" : "Publish"}</button> : null}{form.id && !form.is_archived ? <button type="button" className="admin-danger-button" onClick={() => { if (window.confirm(`Archive “${form.title}”?`)) void save({ ...form, is_published: false, is_featured: false, is_archived: true }, "Media archived."); }}>Archive</button> : null}{form.id && form.is_archived ? <button type="button" onClick={() => void save({ ...form, is_published: false, is_featured: false, is_archived: false }, "Media restored as a draft.")}>Restore as Draft</button> : null}</div>
            {uploading && <p className="admin-story-muted" role="status">Finish uploading before saving or publishing.</p>}
            {dirty && <p className="admin-story-muted" role="status">You have unsaved changes. Preview opens the last saved version.</p>}
            </fieldset>
          </form>
          <section className="admin-content-list media-admin-list"><div className="admin-list-heading"><div><p className="eyebrow">Library</p><h2>Media Entries</h2></div><button className="admin-text-button" type="button" onClick={() => void loadEntries()}>Refresh</button></div>{loading ? <p>Loading media…</p> : null}{!loading && !filtered.length ? <p className="admin-empty">No media entries match these filters.</p> : null}{filtered.map((entry) => <article className="media-admin-row" key={entry.id}>{entry.cover_image_url ? <img src={entry.cover_image_url} alt="" /> : <div className="media-admin-placeholder" />}<div><span className={`admin-status admin-status-${entry.is_archived ? "archived" : entry.is_published ? "published" : "draft"}`}>{entry.is_archived ? "archived" : entry.is_published ? "published" : "draft"}</span>{entry.is_featured ? <span className="media-admin-featured">Featured</span> : null}<h3>{entry.title}</h3><p>{entry.category} / {entry.media_type}{entry.event_date ? ` / ${entry.event_date}` : ""}</p><small>Updated {new Date(entry.updated_at).toLocaleDateString()}</small><div className="admin-row-actions"><button type="button" disabled={busy} onClick={() => void editEntry(entry.id)}>Edit</button><Link href={`/admin/media/preview/${entry.id}`} target="_blank">Preview</Link>{!entry.is_archived ? <button type="button" disabled={busy || (entry.id === form.id && dirty)} onClick={() => void changeState(entry, { is_published: !entry.is_published, is_archived: false }, entry.is_published ? "Media unpublished." : "Media published.")}>{entry.is_published ? "Unpublish" : "Publish"}</button> : null}{!entry.is_featured && !entry.is_archived ? <button type="button" disabled={busy || (entry.id === form.id && dirty)} onClick={() => void changeState(entry, { is_featured: true }, "Featured media updated.")}>Feature</button> : null}{!entry.is_archived ? <button type="button" className="admin-danger-button" disabled={busy || (entry.id === form.id && dirty)} onClick={() => void changeState(entry, { is_published: false, is_featured: false, is_archived: true }, "Media archived.", true)}>Archive</button> : <button type="button" disabled={busy || (entry.id === form.id && dirty)} onClick={() => void changeState(entry, { is_published: false, is_featured: false, is_archived: false }, "Media restored as a draft.")}>Restore</button>}</div></div></article>)}{libraryCount > 30 ? <nav className="media-admin-pagination" aria-label="Media library pages"><button type="button" disabled={page === 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</button><span>Page {page} of {Math.ceil(libraryCount / 30)}</span><button type="button" disabled={page >= Math.ceil(libraryCount / 30)} onClick={() => setPage((value) => value + 1)}>Next</button></nav> : null}</section>
        </div>
      </main>
    </section>
  );
}
