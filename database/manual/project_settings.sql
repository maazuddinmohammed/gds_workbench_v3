-- database/manual/project_settings.sql
-- Sets the Silver and Gold naming instructions, SCD types and audit columns of the projects listed below, replacing
-- what they had. Not part of the install: run it by hand when you want to (Nov 30, Maaz), for example in VS Code's
-- PostgreSQL connection. Change the projects and the values first; safe to run again.
--
-- Each project it sets moves to a new version, as an applied change set would, so files pulled into VS Code before
-- cannot push the old settings back, and an open draft of that project has to be made again (CHANGE-SET-002).
-- The answer lists each project it set, with its new version; a name that matches no project is left out.

WITH project_to_set (tenant_code, project_name) AS (VALUES
    ('<tenant code>', '<project name>'),
    ('<tenant code>', '<another project name>')
), setting AS (
    SELECT
        'type_1' AS operational_entity_scd_type,
        'type_2' AS dimensional_entity_scd_type,
        'Entity and attribute names are singular, in PascalCase, in full English words (Customer, SalesOrder, '
        'OrderDate). Each entity''s surrogate key is <Entity>ID (CustomerID in Customer); a source identifier that '
        'would be named like it becomes Source<Entity>ID (SourceCustomerID). A link is named after its parent''s '
        'surrogate key (CustomerID pointing at Customer); a second link to the same parent puts its role first '
        '(ReviewerUserID, ApproverUserID).'
            AS operational_naming_instructions,
        'Dimensions are named Dim<Name> and facts Fact<Name>, in PascalCase (DimCustomer, FactSalesOrder); '
        'attributes in PascalCase, in full English words. Each entity''s surrogate key is <Name>Key (CustomerKey in '
        'DimCustomer, SalesOrderKey in FactSalesOrder). A link is named after its parent''s key (CustomerKey pointing '
        'at DimCustomer); a second link to the same dimension puts its role first (BillToCustomerKey, '
        'ShipToCustomerKey).'
            AS dimensional_naming_instructions,
        '[{"name": "HashKey", "data_type": "STRING", "nullable": false, "definition": "Hash of the row''s values, to find changed rows."},
          {"name": "IsActive", "data_type": "BOOLEAN", "nullable": false, "definition": "False once the row is gone from the source."},
          {"name": "GDSBatchID", "data_type": "BIGINT", "nullable": false, "definition": "The load batch that last wrote the row."},
          {"name": "PipelineRunID", "data_type": "STRING", "nullable": false, "definition": "The pipeline run that last wrote the row."},
          {"name": "CreatedDate", "data_type": "TIMESTAMP", "nullable": false, "definition": "When the load first wrote the row."},
          {"name": "UpdatedDate", "data_type": "TIMESTAMP", "nullable": false, "definition": "When the load last changed the row."},
          {"name": "CreatedBy", "data_type": "STRING", "nullable": false, "definition": "Who or what first wrote the row."},
          {"name": "UpdatedBy", "data_type": "STRING", "nullable": false, "definition": "Who or what last changed the row."}]'::jsonb
            AS operational_audit_columns,
        '[{"name": "HashKey", "data_type": "STRING", "nullable": false, "definition": "Hash of the row''s values, to find changed rows."},
          {"name": "IsActive", "data_type": "BOOLEAN", "nullable": false, "definition": "False once the row is gone from the source."},
          {"name": "GDSBatchID", "data_type": "BIGINT", "nullable": false, "definition": "The load batch that last wrote the row."},
          {"name": "PipelineRunID", "data_type": "STRING", "nullable": false, "definition": "The pipeline run that last wrote the row."},
          {"name": "CreatedDate", "data_type": "TIMESTAMP", "nullable": false, "definition": "When the load first wrote the row."},
          {"name": "UpdatedDate", "data_type": "TIMESTAMP", "nullable": false, "definition": "When the load last changed the row."},
          {"name": "CreatedBy", "data_type": "STRING", "nullable": false, "definition": "Who or what first wrote the row."},
          {"name": "UpdatedBy", "data_type": "STRING", "nullable": false, "definition": "Who or what last changed the row."},
          {"name": "EffectiveStartDate", "data_type": "TIMESTAMP", "nullable": false, "definition": "When this version of the row became true."},
          {"name": "EffectiveEndDate", "data_type": "TIMESTAMP", "nullable": true, "definition": "When this version stopped being true; empty for the current one."},
          {"name": "IsCurrent", "data_type": "BOOLEAN", "nullable": false, "definition": "True for the current version of the row."}]'::jsonb
            AS dimensional_audit_columns
), saved AS (
    INSERT INTO project.project_config AS c
        (project_id, operational_entity_scd_type, dimensional_entity_scd_type, operational_naming_instructions,
         dimensional_naming_instructions, operational_audit_columns, dimensional_audit_columns)
    SELECT p.project_id, s.operational_entity_scd_type, s.dimensional_entity_scd_type,
           s.operational_naming_instructions, s.dimensional_naming_instructions, s.operational_audit_columns,
           s.dimensional_audit_columns
      FROM project_to_set AS x
      JOIN core.tenant AS t ON lower(t.tenant_code) = lower(x.tenant_code)
      JOIN project.project AS p ON p.tenant_id = t.tenant_id AND p.is_active
                               AND lower(btrim(p.project_name)) = lower(btrim(x.project_name))
     CROSS JOIN setting AS s
    ON CONFLICT (project_id) DO UPDATE
       SET operational_entity_scd_type     = EXCLUDED.operational_entity_scd_type,
           dimensional_entity_scd_type     = EXCLUDED.dimensional_entity_scd_type,
           operational_naming_instructions = EXCLUDED.operational_naming_instructions,
           dimensional_naming_instructions = EXCLUDED.dimensional_naming_instructions,
           operational_audit_columns       = EXCLUDED.operational_audit_columns,
           dimensional_audit_columns       = EXCLUDED.dimensional_audit_columns,
           updated_time = CURRENT_TIMESTAMP, updated_by = CURRENT_USER
    RETURNING c.project_id
)
UPDATE project.project AS p
   SET project_version = p.project_version + 1, updated_time = CURRENT_TIMESTAMP, updated_by = CURRENT_USER
  FROM saved
 WHERE p.project_id = saved.project_id
RETURNING p.project_name, p.project_version;
