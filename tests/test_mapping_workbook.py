"""Tests for core/mapping_workbook.py: the mapping workbook export and import, on the demo Silver model with the real
mapping of Account from SAP_ERP (test_mapping_code_validation.py)."""

from io import BytesIO

import pytest
from openpyxl import load_workbook

from core import change_sets
from core.mapping_workbook import TABLES_NOTE, check, draft, export, sheet_name, source_tables
from core.problems import NotFound, Refused
from test_mapping_code_validation import mapped, s  # noqa: F401  (s is the fixture)
from test_models import apply

SALES_ORG = {"operational_entity_schema_name": "silver_sales", "operational_entity_name": "SalesOrganization"}
AREA = {"operational_entity_schema_name": "silver_sales", "operational_entity_name": "CustomerSalesArea"}
ACCOUNT = {"operational_entity_schema_name": "silver_sales", "operational_entity_name": "Account"}
KNA1 = {"alias": "k", "role": "source", "object_schema": "sap", "object_name": "KNA1"}


@pytest.fixture
def exported(s):
    """Account's real mapping, with a load order, a switched-off line and a line that starts with "="; a mapping of
    SalesOrganization that loads first; a switched-off mapping; and Account's mapping from another system. Gives
    the file's name and bytes."""
    mapped(s)
    sap = {"system_code": "SAP_ERP"}
    assert apply(s, {
        "operational_entity": [SALES_ORG | {"operational_entity_dependency_order": 1},
                               ACCOUNT | {"operational_entity_dependency_order": 2}],
        "operational_object_mapping": [SALES_ORG | sap | {"operational_object_mapping_transformation": "One row per org.",
                                                          "operational_object_mapping_tables": [KNA1]},
                                       AREA | sap | {"operational_object_mapping_transformation": "Off."},
                                       ACCOUNT | {"system_code": "SALESFORCE_CRM"}],
        "operational_attribute_mapping": [
            ACCOUNT | sap | {"operational_attribute_name": "AccountName", "is_active": False},
            ACCOUNT | sap | {"operational_attribute_name": "AccountType", "operational_attribute_mapping_transformation": "=k.KTOKD"}],
    }) == []
    assert apply(s, {"operational_object_mapping": [AREA | sap | {"is_active": False}]}) == []
    return export(s.conn, s.ben, s.sales, "Silver", "SAP_ERP")


@pytest.fixture
def book(exported):
    name, data = exported
    return name, load_workbook(BytesIO(data))


def test_one_sheet_per_active_mapping_of_the_system_in_load_order(book):
    name, wb = book
    assert name == "Sales_Silver_Mapping_SAP_ERP.xlsx"
    assert wb.sheetnames == ["SalesOrganization", "Account"]


def test_the_mapping_fields_come_first_in_v2s_order(book):
    sheet = book[1]["Account"]
    assert list(sheet.iter_rows(max_row=11, max_col=2, values_only=True)) == [
        ("ProjectName", "Sales"),
        ("TenantName", "Acme Retail"),
        ("SystemCode", "SAP_ERP"),
        ("TargetLayer", "Silver"),
        ("TargetSchema", "silver_sales"),
        ("TargetTableName", "Account"),
        ("DependencyOrder", 2),
        ("SourceTables", "sap|KNA1|k|source|table\nsilver_people|User|u|lookup|silver"),
        ("FilterCriteria", None),
        ("SampleQuery", "FROM sap.KNA1 AS k\nLEFT JOIN meta.system AS sys ON sys.SystemCode = 'SAP_ERP'"),
        ("TransformationLogic", "One row per SAP customer master, per source system."),
    ]
    assert sheet["G8"].value == TABLES_NOTE  # the allowed parts, beside the table list
    assert all(cell.value is None for cell in sheet[12])  # one blank row before the attributes


def test_then_one_row_per_active_attribute_with_its_line(book):
    sheet = book[1]["Account"]
    rows = list(sheet.iter_rows(min_row=13, values_only=True))
    assert rows[0] == ("Index", "TargetColumn", "DataType", "NotNull", "IsNaturalKey", "IsSurrogateKey",
                       "TransformationLogic")
    assert rows[1] == (1, "AccountID", "BIGINT", True, False, True, "Filled by Python")
    assert rows[2] == (2, "CustomerNumber", "STRING", True, True, False, "k.KUNNR, as is.")
    assert rows[3] == (3, "SourceAccountID", "STRING", False, False, False, "Null: this system has no source for it.")
    assert rows[4][1:] == ("AccountName", "STRING", False, False, False, None)  # its line is switched off
    assert len(rows) == 1 + 14
    assert sheet["G18"].value == "=k.KTOKD" and sheet["G18"].data_type == "s"  # text, not a formula


def test_someone_who_cannot_read_the_project_cannot_export_or_import_it(s, exported):
    name, data = exported
    olly = s.conn.execute("""INSERT INTO security.principal (principal_email, principal_display_name)
                             VALUES ('olly@example.com', 'Olly') RETURNING principal_id""").fetchone()[0]
    with pytest.raises(NotFound, match="not found"):
        export(s.conn, olly, s.sales, "Silver", "SAP_ERP")
    with pytest.raises(NotFound, match="not found"):
        check(s.conn, olly, s.sales, "Silver", name, data)


def test_the_table_list_names_each_kind():
    assert source_tables([
        {"alias": "k", "role": "source", "object_schema": "sap", "object_name": "KNA1"},
        {"alias": "c", "role": "added", "operational_entity_schema_name": "silver_sales", "operational_entity_name": "Country"},
        {"alias": "d", "role": "lookup", "dimensional_entity_schema_name": "gold_sales", "dimensional_entity_name": "DimDate"},
    ]) == "sap|KNA1|k|source|table\nsilver_sales|Country|c|added|silver\ngold_sales|DimDate|d|lookup|gold"
    assert source_tables([]) is None


def test_a_sheet_name_is_cut_to_31_characters_and_numbered_when_taken():
    taken = set()
    long = "CustomerSalesAreaPartnerFunctionHistory"
    assert sheet_name(long, taken) == long[:31]
    assert sheet_name(long, taken) == long[:29] + "_2"
    assert sheet_name("Account", taken) == "Account"
    assert sheet_name("ACCOUNT", taken) == "ACCOUNT_2"  # Excel ignores case


# --- Import --------------------------------------------------------------------------------------------------------

def edited(data, cells):
    """The workbook with some cells changed: {(sheet, cell): value}."""
    wb = load_workbook(BytesIO(data))
    for (sheet, cell), value in cells.items():
        wb[sheet][cell] = value
    out = BytesIO()
    wb.save(out)
    return out.getvalue()


def counts(s, change_set_id):
    """Each part's records by what they do, leaving out kinds with none."""
    summary = change_sets.get_change_set(s.conn, s.ben, change_set_id)
    return {part: {k: n for k, n in c.items() if n} for part, c in summary["counts"].items()}


def test_an_unchanged_export_imports_as_a_draft_with_no_changes(s, exported):
    name, data = exported
    found = check(s.conn, s.ben, s.sales, "Silver", name, data)
    assert [(sheet["sheet"], sheet["problems"]) for sheet in found["sheets"]] == [("SalesOrganization", []),
                                                                                  ("Account", [])]
    change_set_id = draft(s.conn, s.ben, s.sales, "Silver", name, data)
    summary = change_sets.get_change_set(s.conn, s.ben, change_set_id)
    assert summary["project_change_set_source"] == "file_import"  # it respects locks (CHANGE-SET-005)
    assert summary["project_change_set_title"] == "Mapping import · Sales_Silver_Mapping_SAP_ERP.xlsx"
    rows = sum(sheet["rows"] for sheet in found["sheets"])
    assert counts(s, change_set_id) == {"operational_object_mapping": {"unchanged": 2},
                                        "operational_attribute_mapping": {"unchanged": rows - 2}}  # no key's row


def test_an_import_updates_fields_and_lines_and_adds_a_line_for_an_attribute_without_one(s, exported):
    name, data = exported
    data = edited(data, {("Account", "B9"): "k.LOEVM IS NULL",  # FilterCriteria
                         ("Account", "G14"): "k.KUNNR",  # the key's row: skipped, Python fills the key
                         ("Account", "G15"): "TRIM(k.KUNNR)",
                         ("Account", "G16"): None,  # switches SourceAccountID's line off
                         ("Account", "G17"): "k.NAME1",  # AccountName's switched-off line, back on
                         ("SalesOrganization", "G15"): "k.VKORG, as is."})  # an attribute with no line yet
    change_set_id = draft(s.conn, s.ben, s.sales, "Silver", name, data)
    assert counts(s, change_set_id)["operational_object_mapping"] == {"changed": 1, "unchanged": 1}
    assert {k: n for k, n in counts(s, change_set_id)["operational_attribute_mapping"].items() if k != "unchanged"} == {
        "added": 1, "changed": 2, "switched_off": 1}
    lines = change_sets.list_changes(s.conn, s.ben, change_set_id, "operational_attribute_mapping")["changes"]
    assert sorted((c["change"], c["record"]["operational_entity_name"], c["record"]["operational_attribute_name"],
                   c["record"].get("operational_attribute_mapping_transformation")) for c in lines) == [
        ("added", "SalesOrganization", "SalesOrganizationCode", "k.VKORG, as is."),
        ("changed", "Account", "AccountName", "k.NAME1"),
        ("changed", "Account", "CustomerNumber", "TRIM(k.KUNNR)"),
        ("switched_off", "Account", "SourceAccountID", None)]


def test_import_004_a_sheet_without_what_the_import_reads_is_not_ok(s, exported):
    name, data = exported
    data = edited(data, {("Account", "A9"): "Filter",
                         ("SalesOrganization", "B4"): "Bronze",
                         ("SalesOrganization", "B8"): "workdayWorker|w|source|view\nsap|KNA1|k|base|table\n"
                                                      "sap|KNA1|k|source|view"})
    sales_org, account = check(s.conn, s.ben, s.sales, "Silver", name, data)["sheets"]
    assert sales_org["problems"] == [{
        "rule_id": "IMPORT-004", "count": 4, "head": ["Cell", "Why"],
        "message": "4 cells the import cannot read. A mapping sheet keeps the export's labels, headings and table "
                   "lines.",
        "items": [["TargetLayer", "Bronze: it must be Silver or Gold."],
                  ["SourceTables", "workdayWorker|w|source|view: a line has five parts, schema|name|alias|role|kind."],
                  ["SourceTables", "sap|KNA1|k|base|table: the role must be source, lookup or added."],
                  ["SourceTables", "sap|KNA1|k|source|view: the kind must be table, silver or gold."]]}]
    assert account["problems"][0]["items"] == [["FilterCriteria", "The label is missing."]]
    assert len(account["problems"]) == 1  # a sheet missing a label is checked no further
    with pytest.raises(ValueError, match="Every sheet must be OK"):
        draft(s.conn, s.ben, s.sales, "Silver", name, data)


def test_import_005_a_file_not_named_for_this_project_and_layer_is_refused(s, exported):
    _, data = exported
    for name in ("Sales_Silver_Mapping_SAP_ERP (1).xlsx", "Sales_Gold_Mapping_SAP_ERP.xlsx",
                 "People_Silver_Mapping_SAP_ERP.xlsx", "Sales_Silver_Mapping_WORKDAY_HR.xlsx"):
        with pytest.raises(Refused, match=r"IMPORT-005: The file must be named Sales_Silver_Mapping_<SystemCode>"):
            check(s.conn, s.ben, s.sales, "Silver", name, data)
    with pytest.raises(Refused, match="IMPORT-005"):
        check(s.conn, s.ben, s.sales, "Gold", "Sales_Gold_Mapping_SAP_ERP.xlsx", data)  # no Gold mapping from SAP_ERP


def test_import_006_an_import_only_updates_saved_mappings_and_their_attributes(s, exported):
    name, data = exported
    sales_org, account = check(s.conn, s.ben, s.sales, "Silver", name, edited(data, {
        ("SalesOrganization", "B6"): "Plant", ("Account", "B15"): "CustomerNo"}))["sheets"]
    assert sales_org["problems"][0]["items"] == [
        ["TargetTableName", "silver_sales.Plant has no SAP_ERP mapping. Add it on the page first, then export it."]]
    assert account["problems"][0]["items"] == [["CustomerNo", "Not an attribute of silver_sales.Account."]]
    [sales_org] = check(s.conn, s.ben, s.sales, "Silver", name, edited(data, {
        ("SalesOrganization", "B8"): "sap|KNA1|k|base|table", ("SalesOrganization", "B6"): "Plant"}))["sheets"][:1]
    assert [p["rule_id"] for p in sales_org["problems"]] == ["IMPORT-004", "IMPORT-006"]  # every problem at once
    sales_org, account = check(s.conn, s.ben, s.sales, "Silver", name, edited(data, {
        ("SalesOrganization", "B3"): "SALESFORCE_CRM", ("Account", "B4"): "Gold"}))["sheets"]
    assert sales_org["problems"][0]["items"] == [["SystemCode", "SALESFORCE_CRM: the file is for SAP_ERP."]]
    assert account["problems"][0] | {"items": None} == {
        "rule_id": "IMPORT-006", "count": 1, "head": ["Cell", "Why"], "items": None,
        "message": "1 cell the import cannot update. An import changes saved mappings only; it never adds a mapping or "
                   "an attribute."}
    assert account["problems"][0]["items"] == [["TargetLayer", "Gold: this is the Silver mapping page."]]


def test_change_set_005_an_import_cannot_change_or_add_a_line_of_a_locked_mapping(s, exported):
    name, data = exported
    sap = {"system_code": "SAP_ERP", "is_locked": True}
    assert apply(s, {"operational_object_mapping": [SALES_ORG | sap, ACCOUNT | sap]}) == []
    change_set_id = draft(s.conn, s.ben, s.sales, "Silver", name, edited(data, {
        ("Account", "G15"): "TRIM(k.KUNNR)", ("SalesOrganization", "G15"): "k.VKORG, as is."}))
    under = "is under a locked operational_object_mapping. Unlock it by hand in the web app first, or take this change out."
    assert [str(p) for p in change_sets.validate(s.conn, s.ben, change_set_id) if p.rule_id == "CHANGE-SET-005"] == [
        f"CHANGE-SET-005: operational_attribute_mapping silver_sales / SalesOrganization / SAP_ERP / SalesOrganizationCode {under}",
        f"CHANGE-SET-005: operational_attribute_mapping silver_sales / Account / SAP_ERP / CustomerNumber {under}"]
    line = ACCOUNT | {"system_code": "SAP_ERP", "operational_attribute_name": "CustomerNumber",
                      "operational_attribute_mapping_transformation": "TRIM(k.KUNNR)"}
    assert apply(s, {"operational_attribute_mapping": [line]}) == []  # a hand edit in the web app can
