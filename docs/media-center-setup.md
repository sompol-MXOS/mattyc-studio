# Media Center setup

## Existing Supabase objects

The Media Center uses the existing `muse-x-sandbox` Supabase project and only these migrations:

- `20261125000000_add_media_center.sql` provides the media entry, gallery and link tables; the private `media-images` bucket; public-read RLS policies; and the service-role-only `replace_media_entry_children` and `set_featured_media_entry` functions.
- `20261125000001_add_admin_login_rate_limits.sql` preserves the shared admin sign-in rate limits.

The application does not require an atomic-save or Storage-lifecycle migration. It never deletes Storage objects automatically. Replacing or removing a photo only removes its database reference after the entry is saved; the existing object remains in the private bucket.

## Required environment variables

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `MATTYC_ADMIN_PASSCODE`
- `MATTYC_ADMIN_SESSION_SECRET`
- Optional: `NEXT_PUBLIC_SITE_URL`

Keep the service-role key, passcode and session secret server-only. The private bucket is read through `/api/media/image`, which checks publication state or the existing signed admin session before issuing a short-lived signed URL.

## Upload and publication behavior

The editor accepts file selection and drag-and-drop for JPEG, PNG and WebP photos. Browser preparation reduces large source images before upload; the server independently validates and converts them to optimized WebP. A draft must be saved before photos can be uploaded. Publishing requires a cover photo plus a story, YouTube video, external link or gallery image.

## Local verification

```powershell
npm.cmd run test:admin
npm.cmd run lint
npm.cmd run build
```

Then sign in at `/admin/media` and verify one draft through upload, save, publish, public display, unpublish and archive. No cleanup test or Storage deletion step is required.

## Deployment commands (run later)

Confirm the CLI is linked to `muse-x-sandbox` before applying any pending migration. If the two migrations are already recorded on that project, `db push` should report no database changes.

```powershell
npx.cmd supabase projects list
npx.cmd supabase link --project-ref meldadrkirxotwzcshgg
npx.cmd supabase migration list --linked
npx.cmd supabase db push --linked
npm.cmd run build
npx.cmd vercel --prod
```

Do not add or apply an atomic-save or Storage-lifecycle migration. These commands do not delete existing Storage files.
