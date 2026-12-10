export function isMediaWriteOrigin(origin: string | null, requestProtocol: string, host: string | null) {
  if (!origin || !host || !/^[a-z0-9.[\]:-]+$/i.test(host)) return false;
  if (requestProtocol !== "http:" && requestProtocol !== "https:") return false;
  try {
    return origin === new URL(`${requestProtocol}//${host}`).origin;
  } catch {
    return false;
  }
}
