# Open an exported .xlsx in real Excel (COM, invisible, read-only) and print what Excel sees.
#   pwsh -File dev\excel-check.ps1 [-Path file.xlsx]     (no path: builds a sample with app\resources\python\xlsx.py)
param([string]$Path)
$ErrorActionPreference = 'Stop'
if (-not $Path) {
  $Path = Join-Path $PSScriptRoot 'excel-check-sample.xlsx'
  $py = Join-Path $PSScriptRoot 'venv\Scripts\python.exe'
  $code = "import base64,sys; sys.path.insert(0, r'$PSScriptRoot\..\app\resources\python'); import xlsx; " +
    "open(r'$Path','wb').write(base64.b64decode(xlsx.op_xlsx({'sheets':[{'name':'History','rows':[['Mode','Expression','Result'],['Scientific','sqrt(2)','1.4142135623730951'],['Standard','a < b','1/3']]},{'name':'Memory','rows':[['Value'],['42']]}]})['b64']))"
  & $py -X utf8 -c $code
}
try { $xl = New-Object -ComObject Excel.Application } catch {
  # Excel's COM server refuses to start from some shells (0x80080005); openpyxl (dev venv only) is a strict second reader.
  "Excel COM unavailable ($($_.Exception.HResult)); reading with openpyxl"
  & (Join-Path $PSScriptRoot 'venv\Scripts\python.exe') -X utf8 -c "import openpyxl; wb=openpyxl.load_workbook(r'$Path'); [print(f'sheet {ws.title!r}: {ws.max_row} rows x {ws.max_column} cols; A1={ws[""A1""].value!r} bold={ws[""A1""].font.b} C2={ws[""C2""].value!r} frozen={ws.freeze_panes}') for ws in wb]; print('openpyxl check: opened OK')"
  exit $LASTEXITCODE
}
$xl.Visible = $false; $xl.DisplayAlerts = $false
try {
  $wb = $xl.Workbooks.Open((Resolve-Path $Path).Path, 0, $true)
  foreach ($ws in $wb.Worksheets) {
    $used = $ws.UsedRange
    "sheet '$($ws.Name)': $($used.Rows.Count) rows x $($used.Columns.Count) cols; A1='$($ws.Range('A1').Text)' B2='$($ws.Range('B2').Text)' C2=$($ws.Range('C2').Value2) ($(($ws.Range('C2').Value2).GetType().Name)) bold=$($ws.Range('A1').Font.Bold)"
  }
  $wb.Close($false)
  'excel check: opened OK'
} finally {
  $xl.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($xl)
}
