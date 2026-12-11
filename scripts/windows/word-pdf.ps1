# e-actes.app : conversion d'un .docx en PDF par Microsoft Word (export des actes, src/export/pdf.ts).
# Usage : powershell -File word-pdf.ps1 -In <fichier.docx> -Out <fichier.pdf>
# Ouvre le document en lecture seule dans une instance de Word invisible, l'enregistre en PDF, ferme le document.
# Word n'est quitté que s'il n'a pas d'autre document ouvert (une instance déjà utilisée n'est pas fermée).
param(
  [Parameter(Mandatory = $true)][string]$In,
  [Parameter(Mandatory = $true)][string]$Out
)
$ErrorActionPreference = 'Stop'
$word = $null
$doc = $null
try {
  $word = New-Object -ComObject Word.Application
  $word.Visible = $false
  $word.DisplayAlerts = 0
  # Open(FileName, ConfirmConversions, ReadOnly, AddToRecentFiles)
  $doc = $word.Documents.Open($In, $false, $true, $false)
  # 17 = wdExportFormatPDF ; champs (Page X sur Y) mis à jour par Word à l'export
  $doc.ExportAsFixedFormat($Out, 17)
  exit 0
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
} finally {
  if ($doc) { $doc.Close($false) | Out-Null }
  if ($word -and $word.Documents.Count -eq 0) { $word.Quit() | Out-Null }
  if ($word) { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null }
}
