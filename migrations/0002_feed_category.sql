-- Restores the folder structure that OPML imports carry. The original import
-- flattened every <outline>, so category is NULL for feeds added before this;
-- re-importing the same OPML fills it in (the upsert keys on xml_url).
--
-- Nullable on purpose: "no folder" is a real state, and a feed added by hand
-- through the add form has no folder to inherit.
ALTER TABLE feeds ADD COLUMN category TEXT;
