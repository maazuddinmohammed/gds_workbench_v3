"""Tests for core/mapping_workbook.py: the mapping workbook export, on the demo Silver model with the real mapping of
Account from SAP_ERP (test_mapping_code_validation.py)."""

from io import BytesIO

import pytest
from openpyxl import load_workbook

from core.mapping_workbook import TABLES_NOTE, export, sheet_name, source_tables
from core.problems import NotFound
from test_mapping_code_validation import mapped, s  # noqa: F401  (s is the fixture)
from test_models import apply

SALES_ORG = {"operational_entity_schema_name": "silver_sales", "operational_entity_name": "SalesOrganization"}
AREA = {"operational_entity_schema_name": "silver_sales", "operational_entity_name": "CustomerSalesArea"}
ACCOUNT = {"operational_entity_schema_name": "silver_sales", "operational_entity_name": "Account"}


@pytest.fixture
def book(s):
    """Account's real mapping, with a load order, a switched-off line and a line that starts with "="; a mapping of
    SalesOrganization that loads first; a switched-off mapping; and Account's mapping from another system."""
    mapped(s)
    sap = {"system_code": "SAP_ERP"}
    assert apply(s, {
        "operational_entity": [SALES_ORG | {"operational_entity_dependency_order": 1},
                               ACCOUNT | {"operational_entity_dependency_order": 2}],
        "operational_object_mapping": [SALES_ORG | sap | {"operational_object_mapping_transformation": "One row per org."},
                                       AREA | sap | {"operational_object_mapping_transformation": "Off."},
                                       ACCOUNT | {"system_code": "SALESFORCE_CRM"}],
        "operational_attribute_mapping": [
            ACCOUNT | sap | {"operational_attribute_name": "AccountName", "is_active": False},
            ACCOUNT | sap | {"operational_attribute_name": "AccountType", "operational_attribute_mapping_transformation": "=k.KTOKD"}],
    }) == []
    assert apply(s, {"operational_object_mapping": [AREA | sap | {"is_active": False}]}) == []
    name, data = export(s.conn, s.ben, s.sales, "Silver", "SAP_ERP")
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


def test_someone_who_cannot_read_the_project_cannot_export_it(s):
    olly = s.conn.execute("""INSERT INTO security.principal (principal_email, principal_display_name)
                             VALUES ('olly@example.com', 'Olly') RETURNING principal_id""").fetchone()[0]
    with pytest.raises(NotFound, match="not found"):
        export(s.conn, olly, s.sales, "Silver", "SAP_ERP")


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
