"""Tests for database/manual/project_cleanup.sql, the file Maaz runs by hand to delete a project's work from one step
on. Every step's rows are built on the demo data first, from the real answers in tests/answers/ (as the step tests
do), then the file runs with the demo project and a step in place of its placeholders."""

import json
from pathlib import Path

from core import models, profiling
from test_mapping_code_validation import ACCOUNT, answer, mapped, step_run
from test_models import ANSWERS, apply, ledger_for, s, tool  # noqa: F401  (s is the fixture)

SQL = (Path(__file__).resolve().parent.parent / "database" / "manual" / "project_cleanup.sql").read_text(encoding="utf-8")

TABLES = {  # every table the file can delete from, by the project's own rows
    "profiles": "workflow.attribute_profile x WHERE x.project_id = %(p)s",
    "enrichment": "workflow.attribute_enrichment x WHERE x.project_id = %(p)s",
    "relationships": "workflow.analysis_result x WHERE x.project_id = %(p)s",
    "subject_areas": "workflow.subject_area_table x JOIN workflow.subject_area a USING (subject_area_id) WHERE a.project_id = %(p)s",
    "silver": "workflow.operational_attribute x JOIN workflow.operational_entity e USING (operational_entity_id) WHERE e.project_id = %(p)s",
    "silver_mapping": "workflow.operational_attribute_mapping x JOIN workflow.operational_object_mapping m USING (operational_object_mapping_id) "
                      "JOIN workflow.operational_entity e USING (operational_entity_id) WHERE e.project_id = %(p)s",
    "silver_code": "workflow.operational_code x JOIN workflow.operational_entity e USING (operational_entity_id) WHERE e.project_id = %(p)s",
    "silver_validation": "workflow.operational_validation_check x JOIN workflow.operational_validation_group g "
                         "USING (operational_validation_group_id) WHERE g.project_id = %(p)s",
    "gold": "workflow.dimensional_attribute x JOIN workflow.dimensional_entity e USING (dimensional_entity_id) WHERE e.project_id = %(p)s",
}


def everything(s):
    """Rows in every step: profiles, enrichment, a relationship, the areas (from the fixture), the Silver model with
    its mapping, code and checks, and the Gold model."""
    kna1 = {"object_schema": "sap", "object_name": "KNA1", "batch_attribute_name": None}
    row = {"row_count": "10", "c0_non_null": "10", "c0_distinct": "10", "c0_blank": "0"}
    profile = profiling.profile_records(kna1, [{"attribute_name": "KUNNR", "attribute_data_type": "STRING"}], [(
        [{"attribute_name": "KUNNR", "attribute_data_type": "STRING"}], row)], None)
    assert apply(s, {"attribute_profile": profile,
                     "attribute_enrichment": [{"object_schema": "sap", "object_name": "KNA1", "attribute_name": "KUNNR",
                                               "is_natural_key": True}],
                     "analysis_result": [{"from_object_schema": "sap", "from_object_name": "KNVV", "from_attribute_name": "KUNNR",
                                          "to_object_schema": "sap", "to_object_name": "KNA1", "to_attribute_name": "KUNNR",
                                          "relationship_kind": "foreign_key"}]}) == []
    mapped(s)  # the Silver model, then the Account mapping from SAP
    for workflow, request in (("operational_code", {"code_files": [ACCOUNT]}), ("operational_validation", {"mappings": [ACCOUNT]})):
        step, run, label, _ = step_run(s, workflow, request)
        documents, _ = step.records(s.cur, run, label, answer(workflow))
        assert apply(s, documents) == []
    ctx, _ = ledger_for(s, "Customer accounts", "dimensional")
    assert not [a for a in (tool(ctx, c["name"], c["arguments"]) for c in json.loads((ANSWERS / "dimensional.json").read_text()))
                if "error" in a]
    assert apply(s, models.to_documents(ctx["ledger"])) == []


def counts(s):
    return {name: s.conn.execute(f"SELECT count(*) FROM {sql}", {"p": s.sales}).fetchone()[0] for name, sql in TABLES.items()}


def clean(s, step):
    return s.conn.execute(SQL.replace("'<tenant code>', '<project name>', '<step>'", f"'acme', ' sales ', '{step}'")).fetchall()


def test_every_step_has_rows_before_the_cleanup(s):
    everything(s)
    assert all(counts(s).values()), counts(s)


def test_cleaning_from_silver_mapping_takes_its_code_and_checks_and_leaves_both_models(s):
    everything(s)
    version = s.conn.execute("SELECT project_version FROM project.project WHERE project_id = %s", (s.sales,)).fetchone()[0]
    [answer_row] = clean(s, "silver_mapping")
    assert answer_row[:2] == ("Sales", version + 1)
    left = counts(s)
    assert [k for k, n in left.items() if n == 0] == ["silver_mapping", "silver_code", "silver_validation"]


def test_cleaning_from_silver_takes_all_of_gold_and_leaves_the_areas(s):
    everything(s)
    clean(s, "silver")
    assert [k for k, n in counts(s).items() if n == 0] == ["silver", "silver_mapping", "silver_code", "silver_validation", "gold"]


def test_cleaning_from_enrichment_leaves_only_the_profiles(s):
    everything(s)
    clean(s, "enrichment")
    assert [k for k, n in counts(s).items() if n] == ["profiles"]


def test_a_step_that_does_not_exist_deletes_nothing_and_answers_nothing(s):
    everything(s)
    before = counts(s)
    assert clean(s, "silver_mappings") == []
    assert counts(s) == before
