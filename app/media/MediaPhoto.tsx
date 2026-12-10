/* eslint-disable @next/next/no-img-element -- Protected image delivery needs the browser's authentication cookie. */
"use client";

import Image from "next/image";
import { useState } from "react";
import { isSafeMediaStoragePath } from "../../lib/media-validation";

const imagePrefix = "/api/media/image/";

function ProtectedPhoto({ src, alt, sizes }: { src: string; alt: string; sizes?: string }) {
  const [failures, setFailures] = useState(0);
  if (failures > 1) return <span className="media-photo-unavailable">Photo unavailable</span>;
  const url = failures ? `${src}?retry=1` : src;
  const onError = () => setFailures((count) => count + 1);
  return sizes
    ? <Image src={url} alt={alt} fill sizes={sizes} unoptimized onError={onError} />
    : <img src={url} alt={alt} loading="lazy" onError={onError} />;
}

export function MediaPhoto({ src, alt, sizes }: { src: string | null; alt: string; sizes?: string }) {
  if (!src?.startsWith(imagePrefix) || !isSafeMediaStoragePath(src.slice(imagePrefix.length))) {
    return <span className="media-photo-unavailable">Photo unavailable</span>;
  }
  return <ProtectedPhoto key={src} src={src} alt={alt} sizes={sizes} />;
}
