"""Excel workbooks (.xlsx): sheets of rows written to a file and read back. Every export and import format builds or
reads its sheets here."""

from datetime import datetime, time
from io import BytesIO

from openpyxl import Workbook, load_workbook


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


def read(data):
    """Each sheet of a workbook, from its bytes: sheet name -> (headings, rows), each row a dict of heading -> cell.
    Every cell is read as text (`text`); headings are trimmed."""
    sheets = {}
    for sheet in load_workbook(BytesIO(data), data_only=True).worksheets:
        rows = [[text(value) for value in row] for row in sheet.iter_rows(values_only=True)]
        headings = [heading and heading.strip() for heading in rows[0]] if rows else []
        sheets[sheet.title] = (headings, [dict(zip(headings, row)) for row in rows[1:]])
    return sheets


def text(value):
    """A cell as text, or None when it is blank. A whole number reads without Excel's .0, and a date without its
    midnight time."""
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    if isinstance(value, datetime) and value.time() == time():
        value = value.date()
    cell = "" if value is None else str(value)
    return cell if cell.strip() else None
