-- 05_process_type.sql
-- Seed: the process types, named as in GDS (Dec 2, Maaz). Every install needs them: a process in the catalog names
-- its type, and the GDS import skips reference lists. Mostly SQL; a Databricks notebook for a step SQL cannot do.
-- Safe to run again: MERGE adds new types and updates descriptions.

MERGE INTO reference.process_type AS t
USING (VALUES
    ('SQL',      'A SQL file.'),
    ('Notebook', 'A Databricks notebook, for a step SQL cannot do.')
) AS s (process_type_name, process_type_description)
ON lower(btrim(t.process_type_name)) = lower(btrim(s.process_type_name))
WHEN MATCHED THEN UPDATE SET
    process_type_description = s.process_type_description,
    updated_time             = CURRENT_TIMESTAMP,
    updated_by               = CURRENT_USER
WHEN NOT MATCHED THEN INSERT (process_type_name, process_type_description)
    VALUES (s.process_type_name, s.process_type_description);
