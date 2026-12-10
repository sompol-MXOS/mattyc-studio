-- REVIEW ONLY: apply manually after review. This additive migration creates the
-- Media Center schema and a private image bucket. It does not alter existing tables.

begin;

create extension if not exists pgcrypto;

create table if not exists public.media_entries (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  category text not null check (category in (
    'performances', 'competitions', 'behind-the-scenes', 'artist-life',
    'press-interviews', 'creative-projects'
  )),
  media_type text not null default 'Photo' check (media_type in (
    'Photo', 'Gallery', 'Video', 'Audio', 'Article', 'Mixed Media'
  )),
  excerpt text,
  description text,
  cover_image_url text,
  cover_storage_path text,
  cover_image_alt text,
  youtube_url text,
  external_url text,
  external_label text,
  event_date date,
  location text,
  repertoire text,
  is_featured boolean not null default false,
  is_published boolean not null default false,
  is_archived boolean not null default false,
  display_order integer check (display_order is null or display_order >= 0),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint media_entries_archive_state check (
    not (is_archived and (is_published or is_featured))
  ),
  constraint media_entries_publication_state check (
    not is_published or (
      published_at is not null
      and cover_storage_path is not null
    )
  )
);

create table if not exists public.media_gallery_images (
  id uuid primary key default gen_random_uuid(),
  media_entry_id uuid not null references public.media_entries(id) on delete cascade,
  image_url text not null,
  storage_path text not null unique,
  alt_text text,
  caption text,
  display_order integer not null default 0 check (display_order >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.media_entry_links (
  id uuid primary key default gen_random_uuid(),
  media_entry_id uuid not null references public.media_entries(id) on delete cascade,
  platform text not null check (platform in (
    'Spotify', 'Apple Music', 'YouTube Music', 'YouTube', 'Instagram',
    'TikTok', 'Facebook', 'External website', 'Press article', 'Other'
  )),
  label text,
  url text not null,
  display_order integer not null default 0 check (display_order >= 0),
  created_at timestamptz not null default now()
);

create unique index if not exists media_entries_single_featured_idx
  on public.media_entries (is_featured)
  where is_featured = true;
create index if not exists media_entries_public_listing_idx
  on public.media_entries (is_published, is_archived, display_order, event_date desc, published_at desc);
create index if not exists media_entries_category_idx
  on public.media_entries (category, is_published, is_archived, event_date desc);
create index if not exists media_gallery_entry_order_idx
  on public.media_gallery_images (media_entry_id, display_order);
create index if not exists media_links_entry_order_idx
  on public.media_entry_links (media_entry_id, display_order);

create or replace function public.set_media_entry_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists media_entries_set_updated_at on public.media_entries;
create trigger media_entries_set_updated_at
before update on public.media_entries
for each row execute function public.set_media_entry_updated_at();

create or replace function public.set_featured_media_entry(target_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.media_entries
    where id = target_id and is_archived = false
  ) then
    raise exception 'Media entry cannot be featured.';
  end if;
  update public.media_entries set is_featured = false where is_featured = true;
  update public.media_entries set is_featured = true where id = target_id;
end;
$$;

create or replace function public.replace_media_entry_children(
  target_id uuid,
  gallery_payload jsonb,
  links_payload jsonb
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.media_gallery_images where media_entry_id = target_id;
  insert into public.media_gallery_images (
    media_entry_id, image_url, storage_path, alt_text, caption, display_order
  )
  select target_id, item.image_url, item.storage_path, item.alt_text, item.caption, item.display_order
  from jsonb_to_recordset(coalesce(gallery_payload, '[]'::jsonb)) as item(
    image_url text, storage_path text, alt_text text, caption text, display_order integer
  );

  delete from public.media_entry_links where media_entry_id = target_id;
  insert into public.media_entry_links (
    media_entry_id, platform, label, url, display_order
  )
  select target_id, item.platform, item.label, item.url, item.display_order
  from jsonb_to_recordset(coalesce(links_payload, '[]'::jsonb)) as item(
    platform text, label text, url text, display_order integer
  );
end;
$$;

revoke all on function public.set_media_entry_updated_at() from public, anon, authenticated;
revoke all on function public.set_featured_media_entry(uuid) from public, anon, authenticated;
revoke all on function public.replace_media_entry_children(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.set_media_entry_updated_at() to service_role;
grant execute on function public.set_featured_media_entry(uuid) to service_role;
grant execute on function public.replace_media_entry_children(uuid, jsonb, jsonb) to service_role;

alter table public.media_entries enable row level security;
alter table public.media_gallery_images enable row level security;
alter table public.media_entry_links enable row level security;

grant select on public.media_entries, public.media_gallery_images, public.media_entry_links
  to anon, authenticated;
revoke insert, update, delete, truncate, trigger, references
  on public.media_entries, public.media_gallery_images, public.media_entry_links
  from anon, authenticated;

drop policy if exists "Published media entries are public" on public.media_entries;
create policy "Published media entries are public"
  on public.media_entries for select to anon, authenticated
  using (is_published = true and is_archived = false);

drop policy if exists "Published media gallery images are public" on public.media_gallery_images;
create policy "Published media gallery images are public"
  on public.media_gallery_images for select to anon, authenticated
  using (exists (
    select 1 from public.media_entries
    where media_entries.id = media_gallery_images.media_entry_id
      and media_entries.is_published = true
      and media_entries.is_archived = false
  ));

drop policy if exists "Published media links are public" on public.media_entry_links;
create policy "Published media links are public"
  on public.media_entry_links for select to anon, authenticated
  using (exists (
    select 1 from public.media_entries
    where media_entries.id = media_entry_links.media_entry_id
      and media_entries.is_published = true
      and media_entries.is_archived = false
  ));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'media-images',
  'media-images',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- No storage.objects policy is created. The private bucket is accessed only by
-- the server-side service-role client. Public delivery goes through the guarded
-- /api/media/image route, which checks publication state before signing a URL.

commit;
