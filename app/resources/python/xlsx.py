"""Minimal .xlsx writer on the standard library (zipfile): text sheets, bold frozen header row, sized columns.

'xlsx' op: {sheets: [{name, rows: [[cell, ...], ...], text_columns?: [0-based column, ...]}]} -> {b64}. The first
row of each sheet is the header. A cell becomes a number only when Excel would hold exactly the value written
(numeric(): the text is exactly a binary64 double's shortest form, inside Excel's range, no leading zeros or trailing
fraction zeros); anything else stays text, so 128-bit results, big integers and expressions survive exactly. Columns listed in
text_columns (expressions, definitions, identifiers) are always text.
Checked against real Excel by dev/excel-check.ps1.
"""
import base64
import io
import re
import zipfile
from decimal import Decimal
from xml.sax.saxutils import escape, quoteattr

from mathparse import CalcError

MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PKG = "http://schemas.openxmlformats.org/package/2006/relationships"
CT = "application/vnd.openxmlformats-officedocument.spreadsheetml"
HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")  # not allowed in XML
NUMBER = re.compile(r"^-?(\d+)(?:\.(\d+))?(?:[eE][-+]?\d+)?$")
EXCEL_MIN, EXCEL_MAX = 2.2250738585072014e-308, 9.99999999999999e307  # smallest normal double; Excel's largest number
STYLES = (f'<styleSheet xmlns="{MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>'
          '<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
          '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
          '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
          '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
          '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
          '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>'
          '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>')


def column(i):
    s = ""
    i += 1
    while i:
        i, r = divmod(i - 1, 26)
        s = chr(65 + r) + s
    return s


def numeric(text):
    """True when Excel would hold exactly this value as a number: the text must be the binary64 double written out
    exactly (Python's shortest form, up to 17 digits: float64 results stay numbers; 9007199254740993 would become …992),
    within Excel's range (no subnormals or values past 9.99999999999999e307: 1e-400 would read as 0), and a number cell
    mustn't lose written form (001011 -> 1011, 1.50 -> 1.5, -0 -> 0). Anything else stays text. (Excel shows 15 digits
    of a longer double but keeps the double.)"""
    m = NUMBER.match(text)
    if not m or (len(m.group(1)) > 1 and m.group(1).startswith("0")) or (m.group(2) or "").endswith("0"):
        return False
    x = float(text)
    if x == 0:
        return text == "0"
    if not EXCEL_MIN <= abs(x) <= EXCEL_MAX:
        return False
    return Decimal(repr(x)) == Decimal(text)  # the text is exactly the double's own shortest form


def cell(ref, value, header, text_only=False):
    text = CONTROL.sub("", str(value if value is not None else ""))[:32767]
    if not header and not text_only and numeric(text):
        return f'<c r="{ref}"><v>{text}</v></c>'
    style = ' s="1"' if header else ""
    return f'<c r="{ref}" t="inlineStr"{style}><is><t xml:space="preserve">{escape(text)}</t></is></c>'


def sheet_xml(rows, text_columns=frozenset()):
    """text_columns: 0-based columns always written as text (expressions, definitions, identifiers)."""
    ncols = max((len(r) for r in rows), default=0)
    widths = [min(60, max([len(str(r[c])) for r in rows if c < len(r)] + [6]) + 2) for c in range(ncols)]
    cols = "".join(f'<col min="{c + 1}" max="{c + 1}" width="{w}" customWidth="1"/>' for c, w in enumerate(widths))
    data = "".join(f'<row r="{n + 1}">' + "".join(cell(f"{column(c)}{n + 1}", v, n == 0, c in text_columns) for c, v in enumerate(r)) + "</row>"
                   for n, r in enumerate(rows))
    pane = '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    return f'{HEAD}<worksheet xmlns="{MAIN}">{pane}{"<cols>" + cols + "</cols>" if cols else ""}<sheetData>{data}</sheetData></worksheet>'


def workbook(sheets):
    """sheets: [(name, rows)] or [(name, rows, text_columns)] -> .xlsx bytes."""
    n = len(sheets)
    files = {
        "[Content_Types].xml": f'{HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        f'<Override PartName="/xl/workbook.xml" ContentType="{CT}.sheet.main+xml"/>'
        f'<Override PartName="/xl/styles.xml" ContentType="{CT}.styles+xml"/>'
        + "".join(f'<Override PartName="/xl/worksheets/sheet{i + 1}.xml" ContentType="{CT}.worksheet+xml"/>' for i in range(n)) + "</Types>",
        "_rels/.rels": f'{HEAD}<Relationships xmlns="{PKG}"><Relationship Id="rId1" Type="{REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>',
        "xl/workbook.xml": f'{HEAD}<workbook xmlns="{MAIN}" xmlns:r="{REL}"><sheets>'
        + "".join(f'<sheet name={quoteattr(s[0])} sheetId="{i + 1}" r:id="rId{i + 1}"/>' for i, s in enumerate(sheets)) + "</sheets></workbook>",
        "xl/_rels/workbook.xml.rels": f'{HEAD}<Relationships xmlns="{PKG}">'
        + "".join(f'<Relationship Id="rId{i + 1}" Type="{REL}/worksheet" Target="worksheets/sheet{i + 1}.xml"/>' for i in range(n))
        + f'<Relationship Id="rId{n + 1}" Type="{REL}/styles" Target="styles.xml"/></Relationships>',
        "xl/styles.xml": HEAD + STYLES,
    }
    for i, s in enumerate(sheets):
        files[f"xl/worksheets/sheet{i + 1}.xml"] = sheet_xml(*s[1:])
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name, text in files.items():
            z.writestr(name, text.encode("utf-8"))
    return buf.getvalue()


def op_xlsx(req):
    sheets, seen = [], set()
    raw = req.get("sheets")
    if not isinstance(raw, list) or not 1 <= len(raw) <= 10:
        raise CalcError("Nothing to export")
    for s in raw:
        rows = s.get("rows") if isinstance(s, dict) else None
        if not isinstance(rows, list) or not all(isinstance(r, list) for r in rows) or sum(len(r) for r in rows) > 200000:
            raise CalcError("Invalid export data")
        text_columns = s.get("text_columns") or []  # optional: columns that are always text
        if not isinstance(text_columns, list) or not all(type(c) is int and 0 <= c < 16384 for c in text_columns):
            raise CalcError("Invalid export data")
        # Excel sheet names: 1–31 chars, unique, none of : \ / ? * [ ]
        name = re.sub(r"[:\\/?*\[\]]", "", str(s.get("name") or "Sheet"))[:31] or "Sheet"
        while name.lower() in seen:
            name = name[:28] + f"_{len(seen)}"
        seen.add(name.lower())
        sheets.append((name, rows, frozenset(text_columns)))
    return {"b64": base64.b64encode(workbook(sheets)).decode("ascii")}


def selftest():
    import xml.dom.minidom
    assert [column(i) for i in (0, 25, 26, 701, 702)] == ["A", "Z", "AA", "ZZ", "AAA"]
    rows = [["Mode", "Expression", "Result"], ["Scientific", "sqrt(2)", "1.4142135623730951"], ["Standard", "a < b & c", "1/3"],
            ["Scientific", "2^200", "1606938044258990275541962092341162602522202993782792835301376"], ["x", "bell\x07", "-2.5e-3"]]
    data = base64.b64decode(op_xlsx({"sheets": [{"name": "History", "rows": rows}, {"name": "Mem:ory", "rows": [["Value"]]}]})["b64"])
    z = zipfile.ZipFile(io.BytesIO(data))
    for n in z.namelist():  # every part is well-formed XML
        xml.dom.minidom.parseString(z.read(n))
    s1 = z.read("xl/worksheets/sheet1.xml").decode()
    text = lambda ref, v: f'<c r="{ref}" t="inlineStr"><is><t xml:space="preserve">{v}</t></is></c>'
    assert '<c r="C2"><v>1.4142135623730951</v></c>' in s1                  # a float64 result: the double, exactly
    assert '<c r="C5"><v>-2.5e-3</v></c>' in s1                             # a number Excel holds exactly
    assert "a &lt; b &amp; c" in s1 and "\x07" not in s1                     # escaped, control char dropped
    assert "<v>1606938044258990275541962092341162602522202993782792835301376</v>" not in s1   # too many digits: text
    assert 'name="Memory"' in z.read("xl/workbook.xml").decode()
    # Number cells only when Excel keeps the exact value and written form; text_columns are always text
    cells = [["Name", "Value", "Expression"], ["a", "9007199254740993", "123.45"], ["b", "1e-400", "2"], ["c", "001011", "x"],
             ["d", "123.45", "0.0"], ["e", "1e309", "-0"], ["f", "1.50", "999999999999999"], ["g", "0", "1e-307"]]
    s = zipfile.ZipFile(io.BytesIO(base64.b64decode(op_xlsx({"sheets": [{"name": "V", "rows": cells, "text_columns": [2]}]})["b64"])))
    s = s.read("xl/worksheets/sheet1.xml").decode()
    assert text("B2", "9007199254740993") in s                            # 2^53 + 1: binary64 would make it …992
    assert text("B3", "1e-400") in s and text("B6", "1e309") in s          # underflow to 0 / past Excel's range
    assert text("B4", "001011") in s and text("B7", "1.50") in s           # leading zeros, trailing zero
    assert '<c r="B5"><v>123.45</v></c>' in s and '<c r="B8"><v>0</v></c>' in s
    assert text("C2", "123.45") in s and text("C3", "2") in s and text("C8", "1e-307") in s   # text column: never a number
    assert numeric("999999999999999") and numeric("-1.5e300") and numeric("1234567890123456") and not numeric("-0")
    assert numeric("0.3333333333333333") and not numeric("12345678901234567") and not numeric("0.10000000000000001")  # past 2^53 / not the double's own form
    assert not numeric("0.0") and not numeric("1e-308") and numeric("2.5e-308") and not numeric("12a")
    for bad in ([-1], ["2"], 2, [True]):
        try:
            op_xlsx({"sheets": [{"name": "V", "rows": cells, "text_columns": bad}]})
            raise AssertionError(f"text_columns {bad!r} accepted")
        except CalcError as e:
            assert str(e) == "Invalid export data"
    print("xlsx selftest ok")


if __name__ == "__main__":
    selftest()
