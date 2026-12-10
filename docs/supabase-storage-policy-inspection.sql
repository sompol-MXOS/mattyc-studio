-- Read-only inspection: this query does not create, alter, or delete anything.
select id, public, file_size_limit, allowed_mime_types
from storage.buckets
where id = 'media-images';

-- Include generic policies as well as bucket-named policies. A permissive
-- policy can apply across buckets without mentioning media-images.
select
  policyname as policy_name,
  permissive as policy_type,
  roles as applicable_roles,
  cmd as sql_command,
  qual as using_expression,
  with_check as with_check_expression
from pg_catalog.pg_policies
where schemaname = 'storage'
  and tablename = 'objects'
order by policyname;
