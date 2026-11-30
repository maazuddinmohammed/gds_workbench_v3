-- database/manual/project_cleanup.sql
-- Deletes a project's work from one step on, with everything built from it, so the steps can be run again from a
-- clean start (Nov 30, Maaz). Not part of the install: run it by hand, for example in VS Code's PostgreSQL connection,
-- after setting the three values just below. Rows are DELETED, locked ones too, and that cannot be undone: take a
-- backup first. The project's scope, settings, context records, change sets and Runs stay.
--
-- The step to clean from, and what goes with it:
--   profiling          profiles, enrichment, relationships, subject areas, and everything below
--   enrichment         table and column enrichment, relationships, subject areas, and everything below
--   relationships      relationships, subject areas, and everything below
--   subject_areas      subject areas, the Silver and Gold models, and everything below
--   silver             the Silver model, its mapping, code and validation, and all of Gold
--   silver_mapping     the Silver mapping, its code and validation
--   silver_code        the Silver code
--   silver_validation  the Silver validation checks
--   gold               the Gold model, its mapping, code and validation
--   gold_mapping       the Gold mapping, its code and validation
--   gold_code          the Gold code
--   gold_validation    the Gold validation checks
--
-- The project moves to a new version, so files pulled into VS Code before cannot push the deleted rows back, and an
-- open draft of the project has to be made again (CHANGE-SET-002). The answer counts the rows deleted from each step;
-- no answer row means the tenant, the project or the step was not found, and nothing was deleted.

WITH chosen (tenant_code, project_name, clean_from) AS (VALUES
    ('<tenant code>', '<project name>', '<step>')
), wipe AS (
    SELECT p.project_id,
           c.clean_from IN ('profiling') AS profiles,
           c.clean_from IN ('profiling', 'enrichment') AS enrichment,
           c.clean_from IN ('profiling', 'enrichment', 'relationships') AS relationships,
           c.clean_from IN ('profiling', 'enrichment', 'relationships', 'subject_areas') AS areas,
           c.clean_from IN ('profiling', 'enrichment', 'relationships', 'subject_areas', 'silver') AS silver,
           c.clean_from IN ('profiling', 'enrichment', 'relationships', 'subject_areas', 'silver', 'silver_mapping')
               AS silver_mapping,
           c.clean_from IN ('profiling', 'enrichment', 'relationships', 'subject_areas', 'silver', 'silver_mapping',
                            'silver_code') AS silver_code,
           c.clean_from IN ('profiling', 'enrichment', 'relationships', 'subject_areas', 'silver', 'silver_mapping',
                            'silver_validation') AS silver_validation,
           c.clean_from IN ('profiling', 'enrichment', 'relationships', 'subject_areas', 'silver', 'gold') AS gold,
           c.clean_from IN ('profiling', 'enrichment', 'relationships', 'subject_areas', 'silver', 'gold', 'gold_mapping')
               AS gold_mapping,
           c.clean_from IN ('profiling', 'enrichment', 'relationships', 'subject_areas', 'silver', 'gold', 'gold_mapping',
                            'gold_code') AS gold_code,
           c.clean_from IN ('profiling', 'enrichment', 'relationships', 'subject_areas', 'silver', 'gold', 'gold_mapping',
                            'gold_validation') AS gold_validation
      FROM chosen AS c
      JOIN core.tenant AS t ON lower(t.tenant_code) = lower(btrim(c.tenant_code))
      JOIN project.project AS p ON p.tenant_id = t.tenant_id AND lower(btrim(p.project_name)) = lower(btrim(c.project_name))
     WHERE c.clean_from IN ('profiling', 'enrichment', 'relationships', 'subject_areas', 'silver', 'silver_mapping',
                            'silver_code', 'silver_validation', 'gold', 'gold_mapping', 'gold_code', 'gold_validation')
),

-- Gold: validation, code and mapping, then the model.
gold_checks AS (
    DELETE FROM workflow.dimensional_validation_check WHERE dimensional_validation_group_id IN (
        SELECT g.dimensional_validation_group_id FROM workflow.dimensional_validation_group AS g
          JOIN wipe AS w USING (project_id) WHERE w.gold_validation)
    RETURNING 1
), gold_groups AS (
    DELETE FROM workflow.dimensional_validation_group AS g USING wipe AS w
     WHERE g.project_id = w.project_id AND w.gold_validation RETURNING 1
), gold_code_systems AS (
    DELETE FROM workflow.dimensional_code_system WHERE dimensional_code_id IN (
        SELECT c.dimensional_code_id FROM workflow.dimensional_code AS c
          JOIN workflow.dimensional_entity AS e USING (dimensional_entity_id) JOIN wipe AS w USING (project_id) WHERE w.gold_code)
    RETURNING 1
), gold_code AS (
    DELETE FROM workflow.dimensional_code WHERE dimensional_entity_id IN (
        SELECT e.dimensional_entity_id FROM workflow.dimensional_entity AS e JOIN wipe AS w USING (project_id) WHERE w.gold_code)
    RETURNING 1
), gold_lines AS (
    DELETE FROM workflow.dimensional_attribute_mapping WHERE dimensional_object_mapping_id IN (
        SELECT m.dimensional_object_mapping_id FROM workflow.dimensional_object_mapping AS m
          JOIN workflow.dimensional_entity AS e USING (dimensional_entity_id) JOIN wipe AS w USING (project_id) WHERE w.gold_mapping)
    RETURNING 1
), gold_mappings AS (
    DELETE FROM workflow.dimensional_object_mapping WHERE dimensional_entity_id IN (
        SELECT e.dimensional_entity_id FROM workflow.dimensional_entity AS e JOIN wipe AS w USING (project_id) WHERE w.gold_mapping)
    RETURNING 1
), gold_attribute_sources AS (
    DELETE FROM workflow.dimensional_attribute_source WHERE dimensional_attribute_id IN (
        SELECT a.dimensional_attribute_id FROM workflow.dimensional_attribute AS a
          JOIN workflow.dimensional_entity AS e USING (dimensional_entity_id) JOIN wipe AS w USING (project_id) WHERE w.gold)
    RETURNING 1
), gold_links AS (
    DELETE FROM workflow.dimensional_link WHERE dimensional_attribute_id IN (
        SELECT a.dimensional_attribute_id FROM workflow.dimensional_attribute AS a
          JOIN workflow.dimensional_entity AS e USING (dimensional_entity_id) JOIN wipe AS w USING (project_id) WHERE w.gold)
    RETURNING 1
), gold_attributes AS (
    DELETE FROM workflow.dimensional_attribute WHERE dimensional_entity_id IN (
        SELECT e.dimensional_entity_id FROM workflow.dimensional_entity AS e JOIN wipe AS w USING (project_id) WHERE w.gold)
    RETURNING 1
), gold_sources AS (
    DELETE FROM workflow.dimensional_entity_source WHERE dimensional_entity_id IN (
        SELECT e.dimensional_entity_id FROM workflow.dimensional_entity AS e JOIN wipe AS w USING (project_id) WHERE w.gold)
    RETURNING 1
), gold_entities AS (
    DELETE FROM workflow.dimensional_entity AS e USING wipe AS w WHERE e.project_id = w.project_id AND w.gold RETURNING 1
),

-- Silver: validation, code and mapping, then the model.
silver_checks AS (
    DELETE FROM workflow.operational_validation_check WHERE operational_validation_group_id IN (
        SELECT g.operational_validation_group_id FROM workflow.operational_validation_group AS g
          JOIN wipe AS w USING (project_id) WHERE w.silver_validation)
    RETURNING 1
), silver_groups AS (
    DELETE FROM workflow.operational_validation_group AS g USING wipe AS w
     WHERE g.project_id = w.project_id AND w.silver_validation RETURNING 1
), silver_code_systems AS (
    DELETE FROM workflow.operational_code_system WHERE operational_code_id IN (
        SELECT c.operational_code_id FROM workflow.operational_code AS c
          JOIN workflow.operational_entity AS e USING (operational_entity_id) JOIN wipe AS w USING (project_id) WHERE w.silver_code)
    RETURNING 1
), silver_code AS (
    DELETE FROM workflow.operational_code WHERE operational_entity_id IN (
        SELECT e.operational_entity_id FROM workflow.operational_entity AS e JOIN wipe AS w USING (project_id) WHERE w.silver_code)
    RETURNING 1
), silver_lines AS (
    DELETE FROM workflow.operational_attribute_mapping WHERE operational_object_mapping_id IN (
        SELECT m.operational_object_mapping_id FROM workflow.operational_object_mapping AS m
          JOIN workflow.operational_entity AS e USING (operational_entity_id) JOIN wipe AS w USING (project_id) WHERE w.silver_mapping)
    RETURNING 1
), silver_mappings AS (
    DELETE FROM workflow.operational_object_mapping WHERE operational_entity_id IN (
        SELECT e.operational_entity_id FROM workflow.operational_entity AS e JOIN wipe AS w USING (project_id) WHERE w.silver_mapping)
    RETURNING 1
), silver_attribute_sources AS (
    DELETE FROM workflow.operational_attribute_source WHERE operational_attribute_id IN (
        SELECT a.operational_attribute_id FROM workflow.operational_attribute AS a
          JOIN workflow.operational_entity AS e USING (operational_entity_id) JOIN wipe AS w USING (project_id) WHERE w.silver)
    RETURNING 1
), silver_links AS (
    DELETE FROM workflow.operational_link WHERE operational_attribute_id IN (
        SELECT a.operational_attribute_id FROM workflow.operational_attribute AS a
          JOIN workflow.operational_entity AS e USING (operational_entity_id) JOIN wipe AS w USING (project_id) WHERE w.silver)
    RETURNING 1
), silver_attributes AS (
    DELETE FROM workflow.operational_attribute WHERE operational_entity_id IN (
        SELECT e.operational_entity_id FROM workflow.operational_entity AS e JOIN wipe AS w USING (project_id) WHERE w.silver)
    RETURNING 1
), silver_sources AS (
    DELETE FROM workflow.operational_entity_source WHERE operational_entity_id IN (
        SELECT e.operational_entity_id FROM workflow.operational_entity AS e JOIN wipe AS w USING (project_id) WHERE w.silver)
    RETURNING 1
), silver_entities AS (
    DELETE FROM workflow.operational_entity AS e USING wipe AS w WHERE e.project_id = w.project_id AND w.silver RETURNING 1
),

-- Subject areas, relationships, enrichment and profiles.
area_tables AS (
    DELETE FROM workflow.subject_area_table WHERE subject_area_id IN (
        SELECT a.subject_area_id FROM workflow.subject_area AS a JOIN wipe AS w USING (project_id) WHERE w.areas)
    RETURNING 1
), areas AS (
    DELETE FROM workflow.subject_area AS a USING wipe AS w WHERE a.project_id = w.project_id AND w.areas RETURNING 1
), relationships AS (
    DELETE FROM workflow.analysis_result AS r USING wipe AS w WHERE r.project_id = w.project_id AND w.relationships RETURNING 1
), column_enrichment AS (
    DELETE FROM workflow.attribute_enrichment AS x USING wipe AS w WHERE x.project_id = w.project_id AND w.enrichment RETURNING 1
), table_enrichment AS (
    DELETE FROM workflow.object_enrichment AS x USING wipe AS w WHERE x.project_id = w.project_id AND w.enrichment RETURNING 1
), profiles AS (
    DELETE FROM workflow.attribute_profile AS x USING wipe AS w WHERE x.project_id = w.project_id AND w.profiles RETURNING 1
), bumped AS (
    UPDATE project.project AS p
       SET project_version = p.project_version + 1, updated_time = CURRENT_TIMESTAMP, updated_by = CURRENT_USER
      FROM wipe AS w
     WHERE p.project_id = w.project_id
    RETURNING p.project_name, p.project_version
)
SELECT b.project_name, b.project_version,
       (SELECT count(*) FROM profiles) AS profiles,
       (SELECT count(*) FROM table_enrichment) + (SELECT count(*) FROM column_enrichment) AS enrichment,
       (SELECT count(*) FROM relationships) AS relationships,
       (SELECT count(*) FROM areas) + (SELECT count(*) FROM area_tables) AS subject_areas,
       (SELECT count(*) FROM silver_entities) + (SELECT count(*) FROM silver_sources) + (SELECT count(*) FROM silver_attributes)
           + (SELECT count(*) FROM silver_links) + (SELECT count(*) FROM silver_attribute_sources) AS silver_model,
       (SELECT count(*) FROM silver_mappings) + (SELECT count(*) FROM silver_lines) AS silver_mapping,
       (SELECT count(*) FROM silver_code) + (SELECT count(*) FROM silver_code_systems) AS silver_code,
       (SELECT count(*) FROM silver_groups) + (SELECT count(*) FROM silver_checks) AS silver_validation,
       (SELECT count(*) FROM gold_entities) + (SELECT count(*) FROM gold_sources) + (SELECT count(*) FROM gold_attributes)
           + (SELECT count(*) FROM gold_links) + (SELECT count(*) FROM gold_attribute_sources) AS gold_model,
       (SELECT count(*) FROM gold_mappings) + (SELECT count(*) FROM gold_lines) AS gold_mapping,
       (SELECT count(*) FROM gold_code) + (SELECT count(*) FROM gold_code_systems) AS gold_code,
       (SELECT count(*) FROM gold_groups) + (SELECT count(*) FROM gold_checks) AS gold_validation
  FROM bumped AS b;
