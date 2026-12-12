"""Excel workbooks (.xlsx): sheets of rows written to a file and read back. Every export and import format builds or
reads its sheets here."""

from datetime import datetime, time
from io import BytesIO

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

BOLD = Font(bold=True)
SHADE = PatternFill("solid", fgColor="E7ECF3")
NOTE = Font(italic=True, color="666666")
EDGE = Border(*[Side("thin", color="A6A6A6")] * 4)
WRAP = Alignment(horizontal="left", vertical="top", wrap_text=True)
CENTER = Alignment(horizontal="center", vertical="top")


def write(sheets):
    """One workbook as bytes, from `sheets`: sheet name -> (column names, rows). A sheet without rows keeps its
    headings, so whoever reads it still finds every column."""
    book = Workbook()
    book.remove(book.active)
    for name, (columns, rows) in sheets.items():
        sheet = book.create_sheet(name)
        sheet.append(columns)
        for row in rows:
            sheet.append(row)
    out = BytesIO()
    book.save(out)
    return out.getvalue()


def write_documents(sheets, widths):
    """One workbook of documents a person reads, as bytes, from `sheets`: sheet name -> (fields, columns, rows).
    The fields come first, one row each: (label, value) or (label, value, note). The value spans every column but the
    last, which holds the note. Then a blank row and a table of `columns` and `rows`. Labels and headings are bold on
    a shade, every cell wraps, and `widths` gives each column's width."""
    book = Workbook()
    book.remove(book.active)
    for name, (fields, columns, rows) in sheets.items():
        sheet = book.create_sheet(name)
        sheet.sheet_view.showGridLines = False
        last = len(columns)
        for r, (label, value, *note) in enumerate(fields, 1):
            _cell(sheet, r, 1, label, heading=True)
            _cell(sheet, r, 2, value)
            sheet.merge_cells(start_row=r, start_column=2, end_row=r, end_column=last - 1)  # the edges take B's border
            if note:
                sheet.cell(r, last, note[0]).font = NOTE
                sheet.cell(r, last).alignment = WRAP
        top = len(fields) + 2
        for c, heading in enumerate(columns, 1):
            _cell(sheet, top, c, heading, heading=True)
        for r, row in enumerate(rows, top + 1):
            for c, value in enumerate(row, 1):
                _cell(sheet, r, c, value)
        for c, width in enumerate(widths, 1):
            sheet.column_dimensions[get_column_letter(c)].width = width
        sheet.auto_filter.ref = f"A{top}:{get_column_letter(last)}{top + len(rows)}"
        sheet.page_setup.orientation, sheet.page_setup.fitToWidth, sheet.page_setup.fitToHeight = "landscape", 1, 0
        sheet.sheet_properties.pageSetUpPr.fitToPage = True  # printed one page wide
    out = BytesIO()
    book.save(out)
    return out.getvalue()


def _cell(sheet, row, column, value, heading=False):
    cell = sheet.cell(row, column, value)
    if isinstance(value, str):
        cell.data_type = "s"  # text, even when it starts with "=": a line of SQL is never a formula
    cell.border = EDGE
    cell.alignment = CENTER if isinstance(value, bool) else WRAP
    if heading:
        cell.font, cell.fill = BOLD, SHADE


def read(data):
    """Each sheet of a workbook, from its bytes: sheet name -> (headings, rows), each row a dict of heading -> cell.
    Every cell is read as text (`text`); headings are trimmed."""
    sheets = {}
    for sheet in load_workbook(BytesIO(data), data_only=True).worksheets:
        rows = [[text(value) for value in row] for row in sheet.iter_rows(values_only=True)]
        headings = [heading and heading.strip() for heading in rows[0]] if rows else []
        sheets[sheet.title] = (headings, [dict(zip(headings, row)) for row in rows[1:]])
    return sheets


def read_documents(data):
    """Each sheet of a workbook of documents (`write_documents`), from its bytes: sheet name -> (fields, headings,
    rows). The fields are label -> value, from columns A and B down to the first blank row; below it, the table is
    read as `read` reads a sheet. Every cell is read as text (`text`); labels and headings are trimmed."""
    sheets = {}
    for sheet in load_workbook(BytesIO(data), data_only=True).worksheets:
        rows = [[text(value) for value in row] for row in sheet.iter_rows(values_only=True)]
        blank = next((r for r, row in enumerate(rows) if not any(row)), len(rows))
        fields = {row[0].strip(): row[1] if len(row) > 1 else None for row in rows[:blank] if row[0]}
        headings = [heading and heading.strip() for heading in rows[blank + 1]] if len(rows) > blank + 1 else []
        sheets[sheet.title] = (fields, headings, [dict(zip(headings, row)) for row in rows[blank + 2:] if any(row)])
    return sheets


def problem(rule_id, message, head, items, count=None):
    """A problem of a sheet as an import's check screen shows it: one rule, what it found, how many (`items` unless
    said), and a short table of where."""
    return {"rule_id": rule_id, "message": message, "count": count or len(items), "head": head, "items": items}


def count(number, noun):
    return f"{number} {noun}" if number == 1 else f"{number} {noun}s"


def text(value):
    """A cell as text, or None when it is blank. A whole number reads without Excel's .0, and a date without its
    midnight time."""
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    if isinstance(value, datetime) and value.time() == time():
        value = value.date()
    cell = "" if value is None else str(value)
    return cell if cell.strip() else None
