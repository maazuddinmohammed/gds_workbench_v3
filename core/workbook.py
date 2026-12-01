"""Excel workbooks (.xlsx): sheets of rows written to a file. Every export format builds its sheets and calls this."""

from io import BytesIO

from openpyxl import Workbook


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
