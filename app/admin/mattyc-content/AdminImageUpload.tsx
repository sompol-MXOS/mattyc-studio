"use client";

import { ChangeEvent, DragEvent, useEffect, useState } from "react";
import {
  isCloseToPortraitRatio,
  MATTYC_IMAGE_ACCEPT,
  type MattycImageFolder,
  validateImageFile,
} from "../../../lib/mattyc-image-upload";

type AdminImageUploadProps = {
  label: string;
  helper: string;
  folder: MattycImageFolder;
  slug: string;
  value: string;
  onChange: (url: string) => void;
  portrait?: boolean;
};

async function imageDimensions(url: string) {
  return new Promise<{ width: number; height: number }>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = reject;
    image.src = url;
  });
}

function uploadImage(body: FormData, onProgress: (progress: number) => void) {
  return new Promise<{ url: string }>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", "/api/admin/mattyc-content/upload");
    request.responseType = "json";
    request.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    });
    request.addEventListener("load", () => {
      const result = (request.response ?? {}) as { url?: string; error?: string };
      if (request.status >= 200 && request.status < 300 && result.url) {
        resolve({ url: result.url });
      } else {
        reject(new Error(result.error || "Image upload failed."));
      }
    });
    request.addEventListener("error", () => reject(new Error("Image upload failed.")));
    request.send(body);
  });
}

export function AdminImageUpload({
  label,
  helper,
  folder,
  slug,
  value,
  onChange,
  portrait = false,
}: AdminImageUploadProps) {
  const [localPreview, setLocalPreview] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [warning, setWarning] = useState("");

  useEffect(() => () => {
    if (localPreview) URL.revokeObjectURL(localPreview);
  }, [localPreview]);

  async function selectImage(file: File) {
    setError("");
    setMessage("");
    setWarning("");
    const validation = validateImageFile(file);
    if (!validation.ok) {
      setError(validation.error);
      return;
    }
    if (!slug.trim()) {
      setError("Enter a title or slug before uploading.");
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    setLocalPreview((current) => {
      if (current) URL.revokeObjectURL(current);
      return previewUrl;
    });
    if (portrait) {
      try {
        const dimensions = await imageDimensions(previewUrl);
        if (!isCloseToPortraitRatio(dimensions.width, dimensions.height)) {
          setWarning("For best results, use a 9:16 portrait image.");
        }
      } catch {
        setWarning("The image dimensions could not be checked, but you can still upload it.");
      }
    }

    setUploading(true);
    setUploadProgress(0);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("folder", folder);
      body.append("slug", slug);
      const result = await uploadImage(body, setUploadProgress);
      onChange(result.url);
      setUploadProgress(100);
      setMessage("Image uploaded. Save changes to publish it.");
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Image upload failed.");
    } finally {
      setUploading(false);
    }
  }

  function onFileInput(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void selectImage(file);
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file && !uploading) void selectImage(file);
  }

  function removeImage() {
    setLocalPreview((current) => {
      if (current) URL.revokeObjectURL(current);
      return "";
    });
    setError("");
    setWarning("");
    setMessage("Image removed. Save changes to publish this update.");
    setUploadProgress(0);
    onChange("");
  }

  const preview = localPreview || value;
  return (
    <fieldset className="admin-image-upload" aria-busy={uploading}>
      <legend>{label}</legend>
      <p className="admin-image-helper">{helper}</p>
      <label
        className={`admin-image-dropzone${dragging ? " is-dragging" : ""}`}
        onDragEnter={(event) => {
          event.preventDefault();
          if (!uploading) setDragging(true);
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <span>{uploading ? `Uploading ${uploadProgress}%` : preview ? "Replace image" : "Drop image here or choose a file"}</span>
        <input
          type="file"
          accept={MATTYC_IMAGE_ACCEPT}
          disabled={uploading}
          onChange={onFileInput}
        />
      </label>
      {uploading ? (
        <progress className="admin-image-progress" max="100" value={uploadProgress}>
          {uploadProgress}%
        </progress>
      ) : null}
      <p className="admin-image-limits">JPG, PNG, or WebP · maximum 5 MB</p>
      {warning ? <p className="admin-image-warning">{warning}</p> : null}
      {message ? <p className="admin-story-success">{message}</p> : null}
      {error ? <p className="admin-story-error">{error}</p> : null}
      {preview ? (
        <div className="admin-image-preview-wrap">
          <div className={`admin-image-preview${portrait ? " admin-image-preview-portrait" : ""}`}>
            {/* Blob previews and arbitrary Supabase/manual URLs are intentionally rendered directly. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview} alt={`${label} preview`} />
          </div>
          <button
            type="button"
            className="admin-image-remove"
            disabled={uploading}
            onClick={removeImage}
          >
            Remove image
          </button>
        </div>
      ) : null}
    </fieldset>
  );
}
