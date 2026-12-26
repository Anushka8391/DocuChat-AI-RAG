-- `documents` was created without row level security, so the public anon key could
-- read, change or delete every user's chunks through the REST API.
--
-- The app reads and writes this table only with the service role, which bypasses RLS.
-- RLS with no policies therefore denies anon/authenticated access without affecting it.
alter table public.documents enable row level security;

revoke all on table public.documents from anon, authenticated;

-- Re-embedding: rows written with `text-embedding-004` are not comparable with
-- `gemini-embedding-2` vectors (the column stays vector(768)). If any exist, delete
-- them and upload those files again. Deliberately left as a manual step:
--   delete from public.documents;
