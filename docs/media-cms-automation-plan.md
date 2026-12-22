# Media Center assisted-draft workflow — implementation plan

Status: design only; no implementation, credentials, migrations, or production changes.

## Goal

Turn a batch of event photos and a few facts into a complete unpublished Media Center entry, without requiring the editor to enter each caption, field, or image individually. Keep publication in the existing signed-in admin workflow.

## v1: private batch import, no custom ChatGPT plugin required

1. The assistant selects and orders source photos, prepares concise editorial copy, accessible alt text, and a versioned event manifest. Media is supplied privately by the owner, never committed to this repository.
2. In the existing Media Center admin, the owner can select the manifest and its photo files together in one import operation. The importer previews the proposed metadata, cover, order, and individual errors before writing anything. Use file matching by exact unique basename, not a remote URL or a local machine path.
3. After confirmation, create an unpublished draft through the existing validation and save mechanisms. The browser prepares each image as in the existing editor; the server must independently validate and optimize it before placing it in the existing private bucket. Upload the cover and gallery after the draft exists; save the returned storage paths with their alt text and captions.
4. Show the resulting existing authenticated draft preview. The owner reviews and publishes from the existing admin. Failed uploads remain an unpublished draft with a clear retry status; never claim an import succeeded while required photos are missing.

An import UI is a fallback for accounts without private MCP write tools or reliable workstation automation. It requires one authenticated batch upload rather than repeated manual CMS operations. It does not run unattended or grant an assistant access to arbitrary desktop files.

## Proposed manifest contract

Version 1 contains an event identifier/idempotency key, title, slug, category, media type, excerpt, description, event date (ISO date), location, repertoire, one cover filename plus alt text, and an ordered list of gallery filenames, captions and alt text. Optional video and external links follow the existing validation. It contains no credentials, storage paths, binary content, or publication flags. Map the manifest to actual field names and allowed category/media values in the existing CMS validators rather than inventing a second database schema.

Reject unknown or malformed fields, duplicate/conflicting file names, missing files, invalid file types or unsafe filenames, over-limit input, and unsupported media. Use a confirmed idempotency strategy: the same event import must not create duplicate drafts or overwrite an existing published entry. Show a clear conflict for existing entries that require an editor decision.

## Security and compatibility

- Preserve the existing signed admin session and same-origin checks on `/api/admin/media` and `/api/admin/media/upload`.
- Reuse `lib/media-validation.ts`, image preparation/processing, private `media-images` storage and protected image delivery. No client-side service-role key, admin passcode, session secret, anonymous write policy, or broad database permission.
- Force all automated/imported content to draft; never allow publish, feature, archive, delete, arbitrary storage paths, or updates to published entries via the importer. Preserve existing editor publication checks.
- Respect existing media setup documentation: no automatic Storage deletion/lifecycle changes or unrelated database migration. If a change is genuinely required, explain it and review separately.
- Strip location/EXIF metadata from delivery images through existing verified server processing. Preserve original source photos separately. No public repository media, unpublished draft details, or private source links.
- Keep request limits, file-size/pixel limits, validation, error handling, retry safety and logs without secrets or raw photo content.

## Optional v2: direct agent integration

Once v1 is verified, evaluate an authenticated draft-only integration with dedicated least-privilege credentials (for example, a private OAuth-protected MCP service on an eligible workspace). It should create/read only its own drafts, ingest explicitly provided files through a private controlled transfer path, return only authorized preview/status, and have no publication or deletion tool. Do not relax the existing browser session checks. A ChatGPT subscription alone does not solve media-byte transfer or service authentication. Verify actual connector support and file handling before building or purchasing anything.

## Implementation and review gates

- Read the relevant installed Next.js documentation under `node_modules/next/dist/docs/` as required by AGENTS.md before writing implementation code.
- Inspect current admin editor, validators, upload/image processing and draft preview; create a testable shared importer interface without rewriting the existing CMS.
- Test valid photo-only imports, mixed file types, manifest/filename mismatch, oversized/corrupt input, duplicate key or existing published item, unauthenticated/foreign-origin requests, retry of partial uploads, private draft isolation and attempted publication flags.
- Run the existing admin test suite, lint and build; review a non-production preview with authorized test media. Confirm originals remain untouched, mobile editor usability, draft privacy, and correct cover/gallery sequence.
- Obtain owner approval before merging/deploying to production. Verify a single prepared event ultimately yields one complete draft and that manual publication is still required.

No automated import is implemented by this document.
