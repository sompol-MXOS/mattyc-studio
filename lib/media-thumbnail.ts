export function youtubeThumbnail(videoId: string, attempt: number) {
  const variant = ["maxresdefault", "hqdefault", "default"][attempt];
  return variant && /^[A-Za-z0-9_-]{11}$/.test(videoId)
    ? `https://i.ytimg.com/vi/${videoId}/${variant}.jpg`
    : null;
}
