-- Alt text for the two independent Creation landing-page project covers.
-- Safe and additive: no existing rows, policies, or storage rules are changed.

alter table public.mattyc_projects
  add column if not exists cover_image_alt text;

comment on column public.mattyc_projects.cover_image_alt is
  'Accessible alt text for the project cover shown on the Creation landing page.';
