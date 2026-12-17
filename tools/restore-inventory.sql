-- Use only on the isolated restored PostgreSQL snapshot with storage.objects loaded.
-- Keep the result private. The matching key is SHA-256 of UTF-8 bucket/name.
select coalesce(json_agg(json_build_object(
  'key', encode(sha256(convert_to(bucket_id || '/' || name, 'UTF8')), 'hex'),
  'bytes', (metadata->>'size')::bigint
)), '[]'::json)
from storage.objects where bucket_id in ('health-documents','practitioner-credentials');
