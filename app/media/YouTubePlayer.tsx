/* eslint-disable @next/next/no-img-element -- The click-to-play thumbnail intentionally avoids loading the third-party player or adding a broad image host allowlist. */
"use client";

import { useState } from "react";
import { youtubeThumbnail } from "../../lib/media-thumbnail";

export function YouTubePlayer({ videoId, title, vertical = false }: { videoId: string; title: string; vertical?: boolean }) {
  const [playing, setPlaying] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const thumbnail = youtubeThumbnail(videoId, attempt);
  return (
    <div className={`media-video${vertical ? " media-video-vertical" : ""}`}>
      {playing ? (
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0`}
          title={title}
          allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      ) : (
        <button type="button" onClick={() => setPlaying(true)} aria-label={`Play ${title}`}>
          {/* YouTube thumbnails are public media assets and load only when this section is rendered. */}
          {thumbnail && <img src={thumbnail} alt="" loading="lazy"
            onLoad={(event) => {
              if (attempt === 0 && event.currentTarget.naturalWidth <= 120) setAttempt(1);
            }}
            onError={() => setAttempt((current) => current + 1)} />}
          <span>▶</span>
        </button>
      )}
    </div>
  );
}
