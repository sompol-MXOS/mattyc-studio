import { randomUUID } from "node:crypto";
import { createServer } from "node:http";

// Only the PostgREST and Storage subset used by the Media Center. Database
// constraints and privilege enforcement are tested separately on PostgreSQL.
export function mediaSupabaseStub(port) {
  const entries = new Map();
  const objects = new Map();
  let writeCount = 0;
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, `http://127.0.0.1:${port}`);
    const pathname = decodeURIComponent(url.pathname);
    const admin = request.headers.apikey === "media-qa-service";
    const reply = (status, value, headers = {}) => {
      response.writeHead(status, { "Content-Type": "application/json", ...headers });
      response.end(request.method === "HEAD" ? undefined : JSON.stringify(value));
    };
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    const json = () => JSON.parse(bytes.toString() || "{}");
    const publicEntry = (entry) => entry.is_published && !entry.is_archived;
    if (pathname.startsWith("/rest/v1/rpc/") && admin) {
      const name = pathname.split("/").at(-1);
      if (name === "get_admin_login_rate_limit" || name === "record_admin_login_failure") return reply(200, 0);
      if (name === "clear_admin_login_failures") return reply(200, null);
      if (name === "replace_media_entry_children") {
        const { target_id, gallery_payload, links_payload } = json();
        const entry = entries.get(target_id);
        if (!entry) return reply(404, { message: "Entry missing", code: "PGRST116" });
        const now = new Date().toISOString();
        entry.gallery = gallery_payload.map((photo) => ({
            ...photo, id: entry.gallery.find((item) => item.storage_path === photo.storage_path)?.id ?? randomUUID(),
            media_entry_id: target_id, created_at: now,
          }));
        entry.links = links_payload.map((link) => ({ ...link, id: randomUUID(), media_entry_id: target_id, created_at: now }));
        return reply(200, null);
      }
      if (name === "set_featured_media_entry") {
        const { target_id } = json();
        if (!entries.has(target_id)) return reply(404, { message: "Entry missing", code: "PGRST116" });
        const now = new Date().toISOString();
        for (const entry of entries.values()) {
          const featured = entry.id === target_id;
          if (entry.is_featured !== featured) entry.updated_at = now;
          entry.is_featured = featured;
        }
        return reply(200, null);
      }
    }
    const match = pathname.match(/^\/rest\/v1\/(media_entries|media_gallery_images|media_entry_links)$/);
    if (match?.[1] === "media_entries" && admin && request.method === "POST") {
      const input = json();
      if (entries.has(input.id)) return reply(409, { message: "Duplicate entry", code: "23505" });
      const now = new Date().toISOString();
      const entry = { ...input, created_at: now, updated_at: now, gallery: [], links: [] };
      entries.set(entry.id, entry);
      writeCount++;
      return reply(201, request.headers.accept === "application/vnd.pgrst.object+json" ? { id: entry.id } : [{ id: entry.id }]);
    }
    if (match?.[1] === "media_entries" && admin && request.method === "PATCH") {
      const id = url.searchParams.get("id")?.replace(/^eq\./, "");
      const version = url.searchParams.get("updated_at")?.replace(/^eq\./, "");
      const entry = id ? entries.get(id) : null;
      if (!entry || (version && entry.updated_at !== version)) {
        return reply(200, request.headers.accept === "application/vnd.pgrst.object+json" ? null : []);
      }
      Object.assign(entry, json(), { updated_at: new Date().toISOString() });
      writeCount++;
      return reply(200, request.headers.accept === "application/vnd.pgrst.object+json" ? { id: entry.id } : [{ id: entry.id }]);
    }
    if (match && ["GET", "HEAD"].includes(request.method)) {
      const visible = [...entries.values()].filter((entry) => admin || publicEntry(entry));
      let rows = match[1] === "media_entries" ? visible : visible.flatMap((entry) =>
        match[1] === "media_gallery_images" ? entry.gallery : entry.links);
      for (const [column, filter] of url.searchParams) {
        if (filter.startsWith("eq.")) rows = rows.filter((row) => String(row[column]) === filter.slice(3));
        if (filter.startsWith("neq.")) rows = rows.filter((row) => String(row[column]) !== filter.slice(4));
        if (filter.startsWith("ilike.")) rows = rows.filter((row) => String(row[column]).toLowerCase().includes(filter.slice(7, -1).toLowerCase()));
        if (column === "or") {
          const search = filter.match(/\.ilike\.%([^%]+)%/i)?.[1].toLowerCase() ?? "";
          rows = rows.filter((row) => [row.title, row.description, row.repertoire].some((value) => value?.toLowerCase().includes(search)));
        }
      }
      const offset = Number(url.searchParams.get("offset")) || 0;
      const total = rows.length;
      rows = rows.slice(offset, offset + (Number(url.searchParams.get("limit")) || total));
      if (request.headers.accept === "application/vnd.pgrst.object+json") return reply(200, rows[0] ?? null);
      return reply(200, rows, { "Content-Range": rows.length ? `${offset}-${offset + rows.length - 1}/${total}` : `*/${total}` });
    }
    const storage = "/storage/v1/object/";
    if (pathname.startsWith(storage) && admin && request.method === "POST") {
      const path = pathname.slice(storage.length);
      if (path.startsWith("media-images/")) {
        const key = path.slice("media-images/".length);
        // Supabase sends binary bytes or multipart. Retain valid WebP bytes only.
        const start = bytes.indexOf("RIFF");
        if (start < 0) return reply(400, { message: "Expected WebP" });
        const size = bytes.readUInt32LE(start + 4) + 8;
        objects.set(key, bytes.subarray(start, start + size));
        return reply(200, { Key: path });
      }
      if (path.startsWith("sign/media-images/")) {
        const key = path.slice("sign/media-images/".length);
        return objects.has(key) ? reply(200, { signedURL: "/object/sign/media-images/" + key + "?token=mock" })
          : reply(404, { message: "Mock photo missing", statusCode: "404" });
      }
    }
    if (pathname.startsWith(storage + "sign/media-images/") && url.searchParams.get("token") === "mock") {
      const photo = objects.get(pathname.slice((storage + "sign/media-images/").length));
      if (photo) {
        response.writeHead(200, { "Content-Type": "image/webp" }).end(photo);
        return;
      }
    }
    reply(404, { message: "No fixture for this request" });
  });
  return { server, entries, objects, get writeCount() { return writeCount; } };
}
