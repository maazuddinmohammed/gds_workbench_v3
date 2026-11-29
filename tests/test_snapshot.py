"""Tests for snapshots and pushes (core/snapshot.py): what a pull's zip holds and how a pushed zip is loaded into a
change set. Azure storage cannot be reached locally, so the zips go in and out as bytes."""

import io
import json
import zipfile

import pytest

from core import change_sets, prompts, snapshot
from core.problems import Refused
from core.tenant_lock import take_lock
from tests_helpers import apply_scope_draft, make_scope_draft

VBAK = {"tenant_code": "ACME", "system_code": "SAP_ERP", "connection_code": "sap_erp", "object_schema": "sap",
        "object_name": "VBAK", "is_active": True}
KNA1 = VBAK | {"object_name": "KNA1"}


@pytest.fixture
def d(demo_data):
    take_lock(demo_data.conn, demo_data.ben, demo_data.acme)
    assert apply_scope_draft(demo_data.conn, demo_data.ben, make_scope_draft(demo_data.conn, demo_data.ben, demo_data.sales, [VBAK], "VBAK")) == []
    return demo_data


def files(data):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        return {name: z.read(name).decode() for name in z.namelist()}


def zipped(found):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as z:
        for name, text in found.items():
            z.writestr(name, text)
    return buffer.getvalue()


def test_a_snapshot_holds_the_version_and_one_line_per_scope_row(d):
    snapshot_id, version, data = snapshot.create(d.conn, d.asha, d.sales)  # a Viewer may pull
    found = files(data)
    assert json.loads(found["gds.json"])["project_version"] == version == 2
    lines = [json.loads(line) for line in found["scope.jsonl"].splitlines()]
    assert lines == [{"tenant_code": "ACME", "system_code": "SAP_ERP", "connection_code": "sap_erp",
                      "object_schema": "sap", "object_name": "VBAK", "is_locked": False, "is_active": True}]
    assert "scope.jsonl" in found["README.md"]


def test_a_push_loads_every_line_into_one_change_set_that_reviews_like_any_other(d):
    _, _, data = snapshot.create(d.conn, d.ben, d.sales)
    found = files(data)
    found["scope.jsonl"] += json.dumps(KNA1) + "\n"
    change_set_id = snapshot.start(d.conn, d.ben, d.sales, "Add KNA1")
    assert snapshot.next_upload(d.conn, d.ben, change_set_id) == 1
    summary = snapshot.load(d.conn, d.ben, change_set_id, 1, zipped(found))
    assert summary["project_change_set_status"] == "draft"
    same = {"added": 0, "changed": 0, "switched_off": 0, "unchanged": 1}
    assert summary["counts"] == {"project": same, "project_config": same,
                                 "project_input_scope": {"added": 1, "changed": 0, "switched_off": 0, "unchanged": 1}}
    assert snapshot.next_upload(d.conn, d.ben, change_set_id) == 2
    assert change_sets.apply(d.conn, d.ben, change_set_id) == []


def test_a_push_built_on_an_older_version_is_refused_before_review(d):
    _, _, data = snapshot.create(d.conn, d.ben, d.sales)
    assert apply_scope_draft(d.conn, d.ben, make_scope_draft(d.conn, d.ben, d.sales, [KNA1], "KNA1")) == []
    change_set_id = snapshot.start(d.conn, d.ben, d.sales, "Late push")
    with pytest.raises(Refused) as info:
        snapshot.load(d.conn, d.ben, change_set_id, 1, data)
    assert info.value.rule_id == "CHANGE-SET-002"


def test_a_line_that_is_not_json_stops_the_load_and_names_the_line(d):
    _, _, data = snapshot.create(d.conn, d.ben, d.sales)
    found = files(data)
    found["scope.jsonl"] += "{not json\n"
    change_set_id = snapshot.start(d.conn, d.ben, d.sales, "Broken")
    with pytest.raises(ValueError, match="scope.jsonl line 2"):
        snapshot.load(d.conn, d.ben, change_set_id, 1, zipped(found))


def test_settings_jsonl_holds_the_project_and_its_settings_each_line_naming_its_part(d):
    _, _, data = snapshot.create(d.conn, d.ben, d.sales)
    found = files(data)
    lines = [json.loads(line) for line in found["settings.jsonl"].splitlines()]
    assert [(line["part"], line.get("project_name")) for line in lines] == [("project", "Sales"), ("project_config", None)]
    assert "`project_config` (" in found["README.md"]
    lines[1]["sample_size"] = 7
    found["settings.jsonl"] = "".join(json.dumps(line) + "\n" for line in lines)
    change_set_id = snapshot.start(d.conn, d.ben, d.sales, "Seven samples")
    counts = snapshot.load(d.conn, d.ben, change_set_id, 1, zipped(found))["counts"]
    assert counts["project_config"]["changed"] == 1 and counts["project"]["unchanged"] == 1
    assert change_sets.apply(d.conn, d.ben, change_set_id) == []
    assert change_sets.read_records(d.conn, d.ben, d.sales, "project_config")[0]["sample_size"] == 7


def test_a_line_of_a_file_of_several_parts_must_name_one_of_them(d):
    _, _, data = snapshot.create(d.conn, d.ben, d.sales)
    found = files(data)
    found["settings.jsonl"] += json.dumps({"part": "project_input_scope"}) + "\n"
    change_set_id = snapshot.start(d.conn, d.ben, d.sales, "Wrong part")
    with pytest.raises(ValueError, match="settings.jsonl line 3"):
        snapshot.load(d.conn, d.ben, change_set_id, 1, zipped(found))


def test_context_comes_in_one_file_per_type_and_a_new_record_line_adds_a_record(d):
    group = {"context_group_name": "SAP facts", "context_type_code": "source_information", "system_code": None}
    record = {"context_group_name": "SAP facts", "context_record_number": 1, "context_record_text": "VBAK holds orders."}
    draft = change_sets.make_draft(d.conn, d.ben, d.sales, {"context_group": [group], "context_record": [record]}, "SAP")
    assert change_sets.apply(d.conn, d.ben, draft) == []
    _, _, data = snapshot.create(d.conn, d.ben, d.sales)
    found = files(data)
    lines = [json.loads(line) for line in found["context_records/source_information.jsonl"].splitlines()]
    assert [(line["part"], line["context_group_name"]) for line in lines] == [("context_group", "SAP facts"), ("context_record", "SAP facts")]
    found["context_records/source_information.jsonl"] += json.dumps(
        {"part": "context_record", "context_group_name": "SAP facts", "context_record_number": 2, "context_record_text": "KNA1 holds customers."}) + "\n"
    change_set_id = snapshot.start(d.conn, d.ben, d.sales, "One more fact")
    assert snapshot.load(d.conn, d.ben, change_set_id, 1, zipped(found))["counts"]["context_record"]["added"] == 1


def test_a_jsonl_file_the_server_does_not_read_stops_the_load(d):
    _, _, data = snapshot.create(d.conn, d.ben, d.sales)
    found = files(data) | {"notes.jsonl": "{}\n"}
    change_set_id = snapshot.start(d.conn, d.ben, d.sales, "Unknown file")
    with pytest.raises(ValueError, match="notes.jsonl is not a file the server reads"):
        snapshot.load(d.conn, d.ben, change_set_id, 1, zipped(found))


def test_subject_areas_and_relationships_have_a_file_each_and_a_push_of_them_changes_nothing(d):
    area = {"subject_area_name": "Orders", "subject_area_definition": "Sales orders."}
    member = {"subject_area_name": "Orders", "object_schema": "sap", "object_name": "VBAK"}
    draft = change_sets.make_draft(d.conn, d.ben, d.sales, {"subject_area": [area], "subject_area_table": [member]}, "Orders")
    assert change_sets.apply(d.conn, d.ben, draft) == []
    _, _, data = snapshot.create(d.conn, d.ben, d.sales)
    found = files(data)
    assert [json.loads(line)["part"] for line in found["subject-areas.jsonl"].splitlines()] == ["subject_area", "subject_area_table"]
    assert found["relationships.jsonl"] == ""  # no relationships yet: the file is there, empty
    change_set_id = snapshot.start(d.conn, d.ben, d.sales, "Same again")
    counts = snapshot.load(d.conn, d.ben, change_set_id, 1, zipped(found))["counts"]
    assert counts["subject_area"]["unchanged"] == counts["subject_area_table"]["unchanged"] == 1


def test_a_scope_table_has_rows_to_read_and_enrichment_to_edit_with_empty_lines_that_change_nothing(d):
    _, _, data = snapshot.create(d.conn, d.ben, d.sales)
    found = files(data)
    rows = found["tables/sap/VBAK.rows"].splitlines()
    assert rows[0].startswith('table {"object_schema": "sap", "object_name": "VBAK"') and rows[1].startswith("attribute_name|")
    lines = [json.loads(line) for line in found["tables/sap/VBAK.jsonl"].splitlines()]
    assert lines[0] == {"file": "table", "object_schema": "sap", "object_name": "VBAK"}
    assert lines[1] == {"part": "object_enrichment", "object_definition": None, "object_grain": None}
    assert len(lines) == 2 + len(rows) - 2 and all(line["part"] == "attribute_enrichment" for line in lines[2:])
    change_set_id = snapshot.start(d.conn, d.ben, d.sales, "Nothing yet")
    counts = snapshot.load(d.conn, d.ben, change_set_id, 1, zipped(found))["counts"]
    assert "object_enrichment" not in counts and "attribute_enrichment" not in counts  # empty lines change nothing
    lines[1]["object_definition"] = "Sales order headers."
    lines[2]["attribute_definition"] = "The client."
    found["tables/sap/VBAK.jsonl"] = "".join(json.dumps(line) + "\n" for line in lines)
    change_set_id = snapshot.start(d.conn, d.ben, d.sales, "Define VBAK")
    counts = snapshot.load(d.conn, d.ben, change_set_id, 1, zipped(found))["counts"]
    assert counts["object_enrichment"]["added"] == counts["attribute_enrichment"]["added"] == 1
    assert change_sets.apply(d.conn, d.ben, change_set_id) == []
    [table] = change_sets.read_records(d.conn, d.ben, d.sales, "object_enrichment")
    assert (table["object_schema"], table["object_name"], table["object_definition"]) == ("sap", "VBAK", "Sales order headers.")


def test_a_name_a_file_cannot_hold_becomes_an_underscore_and_its_code():
    assert snapshot.file_name("sales/orders v1") == "sales_2forders_20v1"
    assert snapshot.file_name("kics_entity_v1") == "kics_entity_v1"


ENTITY = {"operational_entity_schema_name": "silver_sales", "operational_entity_name": "SalesOrder"}
SILVER_ORDER = {
    "operational_entity": [ENTITY | {"operational_entity_definition": "A sales order.", "operational_entity_grain": "One row per order."}],
    "operational_attribute": [
        ENTITY | {"operational_attribute_name": "SalesOrderID", "operational_attribute_data_type": "BIGINT",
                  "operational_attribute_ordinal_position": 1, "is_surrogate_key": True, "is_nullable": False},
        ENTITY | {"operational_attribute_name": "SalesOrderNumber", "operational_attribute_data_type": "STRING",
                  "operational_attribute_ordinal_position": 2, "is_natural_key": True, "is_nullable": False},
        ENTITY | {"operational_attribute_name": "OrderDate", "operational_attribute_data_type": "DATE",
                  "operational_attribute_ordinal_position": 3, "is_nullable": True}],
    "operational_entity_source": [ENTITY | {"object_schema": "sap", "object_name": "VBAK"}],
    "operational_object_mapping": [ENTITY | {"system_code": "SAP_ERP", "operational_object_mapping_tables": [
        {"alias": "v", "role": "source", "object_schema": "sap", "object_name": "VBAK"}]}],
    "operational_attribute_mapping": [ENTITY | {"system_code": "SAP_ERP", "operational_attribute_name": "SalesOrderNumber",
                                                "operational_attribute_mapping_transformation": "v.VBELN as it is."}],
    "operational_code": [ENTITY | {"operational_file_name": "sales_order_sap_erp.sql", "operational_code_text": "SELECT 1"}],
}


def test_a_silver_entity_has_a_folder_with_its_entity_mapping_validation_and_code(d):
    assert change_sets.apply(d.conn, d.ben, change_sets.make_draft(d.conn, d.ben, d.sales, SILVER_ORDER, "SalesOrder")) == []
    _, _, data = snapshot.create(d.conn, d.ben, d.sales)
    found = files(data)
    folder = "silver/silver_sales/SalesOrder"
    entity = [json.loads(line) for line in found[f"{folder}/entity.jsonl"].splitlines()]
    assert entity[0] == {"file": "entity"} | ENTITY
    assert [line["part"] for line in entity[1:]] == ["operational_entity", "operational_attribute", "operational_attribute",
                                                    "operational_attribute", "operational_entity_source"]
    mapping = [json.loads(line) for line in found[f"{folder}/mapping.jsonl"].splitlines()]
    assert [(line["part"], line.get("operational_attribute_name"), line.get("operational_attribute_mapping_transformation"))
            for line in mapping[1:]] == [("operational_object_mapping", None, None),
                                         ("operational_attribute_mapping", "SalesOrderNumber", "v.VBELN as it is."),
                                         ("operational_attribute_mapping", "OrderDate", None)]  # an empty line to fill in
    assert found[f"{folder}/validation.jsonl"] == json.dumps({"file": "validation"} | ENTITY) + "\n"
    assert found[f"{folder}/sales_order_sap_erp.sql"] == "SELECT 1"
    starter = found[f"{folder}/code-starter.txt"]  # what a code Run starts from, from the applied mapping
    assert "save it in this folder as SalesOrder_SAP_ERP.sql" in starter
    assert "[v.VBELN as it is.] AS SalesOrderNumber" in starter and "AS OrderDate, -- NOT MAPPED" in starter

    mapping[3]["operational_attribute_mapping_transformation"] = "v.AUDAT as a date."
    found[f"{folder}/mapping.jsonl"] = "".join(json.dumps(line) + "\n" for line in mapping)
    found[f"{folder}/sales_order_sap_erp.sql"] = "SELECT v.VBELN AS SalesOrderNumber FROM sap.VBAK AS v"
    change_set_id = snapshot.start(d.conn, d.ben, d.sales, "Map the date, write the SQL")
    counts = snapshot.load(d.conn, d.ben, change_set_id, 1, zipped(found))["counts"]
    assert counts["operational_attribute_mapping"] == {"added": 1, "changed": 0, "switched_off": 0, "unchanged": 1}
    assert counts["operational_code"]["changed"] == 1 and counts["operational_entity"]["unchanged"] == 1


def test_a_sql_file_outside_an_entity_folder_stops_the_load(d):
    _, _, data = snapshot.create(d.conn, d.ben, d.sales)
    found = files(data) | {"silver/stray.sql": "SELECT 1"}
    change_set_id = snapshot.start(d.conn, d.ben, d.sales, "Stray SQL")
    with pytest.raises(ValueError, match="silver/stray.sql"):
        snapshot.load(d.conn, d.ben, change_set_id, 1, zipped(found))


def test_the_overviews_list_every_table_area_key_column_and_entity(d):
    assert change_sets.apply(d.conn, d.ben, change_sets.make_draft(d.conn, d.ben, d.sales, SILVER_ORDER, "SalesOrder")) == []
    found = files(snapshot.create(d.conn, d.ben, d.sales)[2])
    overview = found["_overview.rows"].splitlines()
    assert overview[0] == "object_schema|object_name|system_code|row_count|column_count|object_definition|subject_areas"
    assert overview[1].startswith("sap|VBAK|SAP_ERP|") and overview[1].endswith("|[]")
    assert found["_link-columns.rows"] == "none\n"  # no column is marked as a key yet
    entities = found["silver/_entities.rows"].splitlines()
    assert entities[1].startswith("silver_sales|SalesOrder|") and "|3|" in entities[1]  # its three attributes
    assert found["gold/_entities.rows"] == "none\n"
    assert "_overview.rows" in found["README.md"]


def test_a_metadata_snapshot_holds_the_tenants_catalog_by_connection_and_pushes_back_unchanged(d):
    _, version, data = snapshot.create(d.conn, d.asha, d.acme, kind="metadata")  # a Viewer may pull
    found = files(data)
    assert json.loads(found["gds.json"])["kind"] == "metadata" and json.loads(found["gds.json"])["metadata_version"] == version
    assert found["_connections.rows"].splitlines()[0] == "tenant_code|system_code|connection_code|table_count"
    vbak = [json.loads(line) for line in found["tables/ACME.SAP_ERP.sap_erp/sap/VBAK.jsonl"].splitlines()]
    assert vbak[0] == {"file": "table", "tenant_code": "ACME", "system_code": "SAP_ERP", "connection_code": "sap_erp",
                       "object_schema": "sap", "object_name": "VBAK"}
    assert [line["part"] for line in vbak[1:3]] == ["object", "attribute"]
    bronze = [json.loads(line) for line in found["tables/GDS.GDS_US.gds_us/bronze_sap/vbak.jsonl"].splitlines()]
    lineage = [line for line in bronze if line.get("part") == "ingestion_object_mapping"]
    assert [(line["source_object_name"], line["target_object_name"]) for line in lineage] == [("VBAK", "vbak")]
    assert "bronze_sap|vbak|bronze|" in found["tables/GDS.GDS_US.gds_us/_tables.rows"]
    change_set_id = snapshot.start(d.conn, d.ben, d.acme, "Same catalog", kind="metadata")
    counts = snapshot.load(d.conn, d.ben, change_set_id, 1, data, kind="metadata")["counts"]
    assert counts and all(c["added"] == c["changed"] == c["switched_off"] == 0 for c in counts.values())


def test_a_metadata_push_describes_a_column_and_apply_moves_the_metadata_version(d):
    _, version, data = snapshot.create(d.conn, d.ben, d.acme, kind="metadata")
    found = files(data)
    name = "tables/ACME.SAP_ERP.sap_erp/sap/VBAK.jsonl"
    lines = [json.loads(line) for line in found[name].splitlines()]
    column = next(i for i, line in enumerate(lines) if line.get("part") == "attribute")
    lines[column]["attribute_description"] = "The sales document number."
    found[name] = "".join(json.dumps(line) + "\n" for line in lines)
    change_set_id = snapshot.start(d.conn, d.ben, d.acme, "Describe a column", kind="metadata")
    assert snapshot.load(d.conn, d.ben, change_set_id, 1, zipped(found), kind="metadata")["counts"]["attribute"]["changed"] == 1
    assert change_sets.apply(d.conn, d.ben, change_set_id, kind="metadata") == []
    assert snapshot.create(d.conn, d.ben, d.acme, kind="metadata")[1] == version + 1
    late = snapshot.start(d.conn, d.ben, d.acme, "Late", kind="metadata")
    with pytest.raises(Refused) as info:
        snapshot.load(d.conn, d.ben, late, 1, data, kind="metadata")
    assert info.value.rule_id == "CHANGE-SET-007"


def test_each_steps_prompt_comes_with_the_snapshot_the_tenants_own_default_first(d):
    found = files(snapshot.create(d.conn, d.ben, d.sales)[2])
    assert "`context_records/mapping_requirement.jsonl`" in found["prompts/operational_mapping.md"]
    assert "Fixed conventions" in found["prompts/operational.md"]  # the global starter prompt's system text
    assert '"validation_comparison_operator": "equal"' in found["prompts/operational_validation.md"]
    codes = found["_codes.rows"].splitlines()  # the entity types a Silver model may use, with what each means
    assert codes[0] == "list|code|description" and any(r.startswith("operational_entity_type|history|") for r in codes)

    global_id = d.conn.execute("SELECT prompt_id FROM application.prompt WHERE project_workflow = 'operational' "
                               "AND tenant_id IS NULL AND is_default").fetchone()[0]
    own = prompts.copy_prompt(d.conn, d.ben, d.acme, global_id, "ACME Silver model")
    prompts.save_version(d.conn, d.ben, d.acme, own, "Model ACME's way.", "Build {{ subject_area }}.")
    prompts.set_default(d.conn, d.cara, d.acme, own, True)
    found = files(snapshot.create(d.conn, d.ben, d.sales)[2])
    assert "Model ACME's way." in found["prompts/operational.md"] and "Fixed conventions" not in found["prompts/operational.md"]
