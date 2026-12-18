# e-actes.app : conversion d'un .docx en PDF par Microsoft Word (export des actes, src/export/pdf.ts).
# Usage : powershell -File word-pdf.ps1 -In <fichier.docx> -Out <fichier.pdf> [-PdfA]
# -PdfA : PDF conforme ISO 19005 (PDF/A, polices incorporées), base de la facture Factur-X (src/facturx.ts).
# Ouvre le document en lecture seule dans une instance de Word invisible, l'enregistre en PDF, ferme le document.
# Word n'est quitté que s'il n'a pas d'autre document ouvert (une instance déjà utilisée n'est pas fermée).
param(
  [Parameter(Mandatory = $true)][string]$In,
  [Parameter(Mandatory = $true)][string]$Out,
  [switch]$PdfA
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
  if ($PdfA) {
    # ExportAsFixedFormat(OutputFileName, ExportFormat, OpenAfterExport, OptimizeFor (0 = impression), Range (0 = tout),
    #   From, To, Item (0 = contenu), IncludeDocProps, KeepIRM, CreateBookmarks (0 = aucun), DocStructureTags,
    #   BitmapMissingFonts, UseISO19005_1)
    $doc.ExportAsFixedFormat($Out, 17, $false, 0, 0, 1, 1, 0, $true, $true, 0, $true, $true, $true)
  } else {
    $doc.ExportAsFixedFormat($Out, 17)
  }
  exit 0
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
} finally {
  if ($doc) { $doc.Close($false) | Out-Null }
  if ($word -and $word.Documents.Count -eq 0) { $word.Quit() | Out-Null }
  if ($word) { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null }
}
