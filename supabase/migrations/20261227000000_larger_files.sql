-- Larger uploads: homework files, Documents and shop papers may be up to 100 MB each
-- (they were 25 MB, 25 MB and 50 MB). Apply AFTER 20261206000000_class_teachers.sql.
--
-- Supabase also has a project-wide limit that no bucket can go above:
-- Dashboard → Storage → Settings → "Upload file size limit". On the Free plan it is
-- at most 50 MB; on Pro you can set it to 100 MB (or more) there.
update storage.buckets set file_size_limit = 104857600   -- 100 MB
 where id in ('homework', 'documents', 'papers');
