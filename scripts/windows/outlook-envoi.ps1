<#
  outlook-envoi.ps1 - used by the Obsidian plugin "Fallkasten".

  This script NEVER sends an email by itself. It only:
    - prepare : opens a pre-filled Outlook compose window (recipients, subject,
                body, attachments, default signature) and then waits until the
                USER clicks Send in Outlook. Once the message shows up in Sent
                Items, it saves a .msg copy and reports the sending date.
    - check   : looks in Sent Items for messages prepared earlier (read-only,
                only if Outlook is already running), and saves their .msg copy.
    - import  : copies every email of a given Outlook folder (e.g. EXPORT) into
                the vault inbox: one sub-folder per email with the .msg original
                and the attachments (signature images skipped). Each imported
                email is then MOVED to a sub-folder (e.g. EXPORT/Importes) of
                the source folder. Nothing is deleted, nothing is sent.
                The plugin writes the Markdown note from the returned data.
    - calendar: synchronises the vault agenda into a dedicated sub-calendar of
                the default calendar (e.g. "Fallkasten"): creates,
                updates and removes ONLY the appointments it created itself
                (recognised by a hidden property). Never sends invitations.
                Without "launch", does nothing if Outlook is not running.

  Requires classic Outlook for Windows (COM). The default account is used.
  Input and output are JSON files whose paths are given by the plugin.
#>
param(
  [Parameter(Mandatory)][ValidateSet('prepare', 'check', 'import', 'calendar')][string]$Mode,
  [Parameter(Mandatory)][string]$JsonPath,
  [Parameter(Mandatory)][string]$ResultPath
)

$ErrorActionPreference = 'Stop'
# Named MAPI property used to recognise our message in Sent Items.
$PROP = 'http://schemas.microsoft.com/mapi/string/{00020329-0000-0000-C000-000000000046}/LcmId'

function Write-Result($obj) {
  $obj | ConvertTo-Json -Depth 6 | Out-File -FilePath $ResultPath -Encoding utf8
}

function Get-RunningOutlook {
  try { return [Runtime.InteropServices.Marshal]::GetActiveObject('Outlook.Application') } catch { return $null }
}

function Get-LcmId($item) {
  try { return [string]$item.PropertyAccessor.GetProperty($PROP) } catch { return $null }
}

# Finds the message carrying our id in a folder, among items sent after $since.
function Find-ById($folder, [string]$id, [datetime]$since, [string]$dateField) {
  $items = $folder.Items
  $items.Sort("[$dateField]", $true)
  $n = [Math]::Min($items.Count, 200)
  for ($i = 1; $i -le $n; $i++) {
    $it = $items.Item($i)
    try { $d = [datetime]$it.$dateField } catch { continue }
    if ($d -lt $since) { break }
    if ((Get-LcmId $it) -eq $id) { return $it }
  }
  return $null
}

function Find-InOutbox($folder, [string]$id) {
  foreach ($it in $folder.Items) { if ((Get-LcmId $it) -eq $id) { return $it } }
  return $null
}

function Save-MsgCopy($item, [string]$dir, [string]$title, [datetime]$sentOn) {
  if (-not $dir) { return $null }
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
  $clean = ($title -replace '[\\/:*?"<>|]', '-').Trim()
  $base = '{0} {1}' -f $sentOn.ToString('yyyy-MM-dd'), $clean
  $path = Join-Path $dir "$base.msg"
  $k = 2
  while (Test-Path -LiteralPath $path) { $path = Join-Path $dir "$base ($k).msg"; $k++ }
  $item.SaveAs($path, 9)  # 9 = olMSGUnicode
  return $path
}

function Get-SentResult($item, $req) {
  $sentOn = [datetime]$item.SentOn
  $msg = $null
  try { $msg = Save-MsgCopy $item $req.msgDir $req.title $sentOn } catch { $msg = $null }
  return @{ status = 'sent'; id = $req.id; sentOn = $sentOn.ToString('yyyy-MM-ddTHH:mm:ss'); msgPath = $msg }
}

# ---------------------------------------------------------------- import helpers

function Get-SmtpAddress($addrEntry, [string]$fallback) {
  try {
    if ($addrEntry -and $addrEntry.Type -eq 'EX') {
      $u = $addrEntry.GetExchangeUser()
      if ($u) { return [string]$u.PrimarySmtpAddress }
    }
  } catch {}
  return $fallback
}

function Get-CleanName([string]$s, [int]$max) {
  $t = ($s -replace '[\\/:*?"<>|#^\[\]\x00-\x1F]', ' ') -replace '\s+', ' '
  $t = $t.Trim().TrimEnd('.').Trim()
  if ($t.Length -gt $max) { $t = $t.Substring(0, $max).Trim().TrimEnd('.').Trim() }
  return $t
}

function Find-FolderByName($folder, [string]$name, [int]$depth) {
  if ($depth -gt 8) { return $null }
  foreach ($c in $folder.Folders) {
    if ($c.Name -ieq $name) { return $c }
    $f = Find-FolderByName $c $name ($depth + 1)
    if ($f) { return $f }
  }
  return $null
}

function Test-InlineImage($a) {
  try { if ($a.PropertyAccessor.GetProperty('http://schemas.microsoft.com/mapi/proptag/0x7FFE000B')) { return $true } } catch {}
  $cid = $null
  try { $cid = [string]$a.PropertyAccessor.GetProperty('http://schemas.microsoft.com/mapi/proptag/0x3712001F') } catch {}
  $ext = ([IO.Path]::GetExtension([string]$a.FileName)).ToLower()
  return [bool]($cid -and (@('.png', '.jpg', '.jpeg', '.gif', '.bmp') -contains $ext) -and $a.Size -lt 204800)
}

function Get-DisplayName($o) {
  $e = ([string]$o.email).ToLower()
  if ($e -and $script:names.ContainsKey($e)) { return $script:names[$e] }
  if ($o.name) { return [string]$o.name }
  return $e
}

function Move-ToDone($item) {
  if (-not $script:done) {
    try { $script:done = $script:src.Folders.Item([string]$script:req.doneSubfolder) } catch { $script:done = $null }
    if (-not $script:done) { $script:done = $script:src.Folders.Add([string]$script:req.doneSubfolder) }
  }
  [void]$item.Move($script:done)
}

try {
  $req = Get-Content -LiteralPath $JsonPath -Raw -Encoding UTF8 | ConvertFrom-Json

  if ($Mode -eq 'import') {
    $ol = Get-RunningOutlook
    if (-not $ol) { Write-Result @{ status = 'outlook_closed' }; exit 0 }
    $ns = $ol.GetNamespace('MAPI')
    $script:src = $null
    foreach ($store in $ns.Stores) {
      $script:src = Find-FolderByName $store.GetRootFolder() ([string]$req.folderName) 0
      if ($script:src) { break }
    }
    if (-not $script:src) { Write-Result @{ status = 'error'; message = "Outlook folder not found: $($req.folderName)" }; exit 0 }
    $script:done = $null

    $mine = @()
    foreach ($acc in $ns.Accounts) { try { $mine += ([string]$acc.SmtpAddress).ToLower() } catch {} }
    $known = @{}
    foreach ($k in @($req.knownIds)) { if ($k) { $known[[string]$k] = $true } }
    $script:names = @{}
    if ($req.emailNames) { foreach ($p in $req.emailNames.PSObject.Properties) { $script:names[$p.Name.ToLower()] = [string]$p.Value } }

    $items = @()
    foreach ($it in $script:src.Items) { $items += $it }
    $imported = @(); $dup = 0; $ignored = 0; $errors = @()

    foreach ($it in $items) {
      try {
        if (-not ([string]$it.MessageClass).StartsWith('IPM.Note')) { $ignored++; continue }
        $mid = $null
        try { $mid = [string]$it.PropertyAccessor.GetProperty('http://schemas.microsoft.com/mapi/proptag/0x1035001F') } catch {}
        if (-not $mid) { $mid = [string]$it.EntryID }
        if ($known.ContainsKey($mid)) { $dup++; Move-ToDone $it; continue }

        $senderEmail = Get-SmtpAddress $it.Sender ([string]$it.SenderEmailAddress)
        $isOut = [bool]($senderEmail -and ($mine -contains $senderEmail.ToLower()))
        $to = @(); $cc = @()
        foreach ($r in $it.Recipients) {
          $e = Get-SmtpAddress $r.AddressEntry ([string]$r.Address)
          $o = @{ name = [string]$r.Name; email = $e; me = [bool]($e -and ($mine -contains $e.ToLower())) }
          if ($r.Type -eq 2) { $cc += $o } elseif ($r.Type -eq 1) { $to += $o }
        }
        if ($isOut) { $when = [datetime]$it.SentOn } else { $when = [datetime]$it.ReceivedTime }
        $date = $when.ToString('yyyy-MM-dd')
        if ($isOut) {
          $who = 'destinataire'
          if ($to.Count) { $who = Get-DisplayName $to[0] }
          $label = [string]$req.labelTo
        } else {
          $who = Get-DisplayName @{ name = [string]$it.SenderName; email = $senderEmail }
          $label = [string]$req.labelFrom
        }
        $base = Get-CleanName ('{0} {1} {2}' -f $date, $label, $who) 40
        $subj = Get-CleanName ([string]$it.Subject) 30
        $folderName = $base
        if ($subj) { $folderName = "$base - $subj" }
        $dir = Join-Path $req.destRoot $folderName
        $k = 2
        while (Test-Path -LiteralPath $dir) { $dir = Join-Path $req.destRoot "$folderName ($k)"; $k++ }
        $folderName = Split-Path $dir -Leaf
        New-Item -ItemType Directory -Path $dir -Force | Out-Null

        $msgName = "$date original.msg"
        $it.SaveAs((Join-Path $dir $msgName), 9)
        $atts = @()
        foreach ($a in $it.Attachments) {
          if (Test-InlineImage $a) { continue }
          $n = Get-CleanName ([string]$a.FileName) 80
          if (-not $n) { $n = 'piece-jointe' }
          if ($a.Type -eq 5 -and -not $n.ToLower().EndsWith('.msg')) { $n += '.msg' }
          $p = Join-Path $dir $n
          $j = 2
          while (Test-Path -LiteralPath $p) {
            $p = Join-Path $dir ('{0} ({1}){2}' -f [IO.Path]::GetFileNameWithoutExtension($n), $j, [IO.Path]::GetExtension($n)); $j++
          }
          $a.SaveAsFile($p)
          $atts += (Split-Path $p -Leaf)
        }

        $imported += @{
          messageId = $mid; folder = $folderName; msg = $msgName; attachments = $atts
          subject = [string]$it.Subject; senderName = [string]$it.SenderName; senderEmail = $senderEmail
          to = $to; cc = $cc; when = $when.ToString('yyyy-MM-ddTHH:mm:ss'); outgoing = $isOut; body = [string]$it.Body
        }
        Move-ToDone $it
      } catch {
        $errors += ('{0} : {1}' -f [string]$it.Subject, $_.Exception.Message)
      }
    }
    Write-Result @{ status = 'ok'; folderPath = [string]$script:src.FolderPath; imported = $imported; duplicates = $dup; ignored = $ignored; errors = $errors }
    exit 0
  }

  if ($Mode -eq 'check') {
    $ol = Get-RunningOutlook
    if (-not $ol) { Write-Result @{ status = 'outlook_closed'; results = @() }; exit 0 }
    $ns = $ol.GetNamespace('MAPI')
    $sent = $ns.GetDefaultFolder(5)    # olFolderSentMail
    $results = @()
    foreach ($r in @($req.items)) {
      $since = [datetime]::Parse($r.since).AddMinutes(-5)
      $it = Find-ById $sent $r.id $since 'SentOn'
      if ($it) { $results += (Get-SentResult $it $r) } else { $results += @{ status = 'not_found'; id = $r.id } }
    }
    Write-Result @{ status = 'ok'; results = $results }
    exit 0
  }

  # ---- calendar ----
  if ($Mode -eq 'calendar') {
    $ol = Get-RunningOutlook
    if (-not $ol) {
      if ($req.launch) { $ol = New-Object -ComObject Outlook.Application }
      else { Write-Result @{ status = 'outlook_closed' }; exit 0 }
    }
    $ns = $ol.GetNamespace('MAPI')
    $cal = $ns.GetDefaultFolder(9)       # olFolderCalendar
    $folder = $null
    foreach ($f in $cal.Folders) { if ($f.Name -eq [string]$req.folderName) { $folder = $f; break } }
    if (-not $folder) { $folder = $cal.Folders.Add([string]$req.folderName, 9) }

    # our appointments, by id (duplicates removed)
    $existing = @{}
    foreach ($it in @($folder.Items)) {
      $id = Get-LcmId $it
      if (-not $id) { continue }                      # created by the user: never touched
      if ($existing.ContainsKey($id)) { $it.Delete() } else { $existing[$id] = $it }
    }

    $created = 0; $updated = 0; $deleted = 0; $errors = @(); $wanted = @{}
    $fmt = 'yyyy-MM-ddTHH:mm'
    foreach ($ev in @($req.events)) {
      try {
        $id = [string]$ev.id
        $wanted[$id] = $true
        $start = [datetime]::ParseExact([string]$ev.start, $fmt, $null)
        $end = [datetime]::ParseExact([string]$ev.end, $fmt, $null)
        $allDay = [bool]$ev.allDay
        $rem = [int]$ev.reminderMinutes
        $imp = [int]$ev.importance
        $busy = $(if ([bool]$ev.busy) { 2 } else { 0 })   # olBusy / olFree
        $item = $existing[$id]
        $isNew = -not $item
        if (-not $isNew -and $item.Subject -eq [string]$ev.subject -and $item.AllDayEvent -eq $allDay -and $item.Start -eq $start -and $item.End -eq $end -and
            $item.Location -eq [string]$ev.location -and ([string]$item.Body).Trim() -eq ([string]$ev.body).Trim() -and
            $item.ReminderMinutesBeforeStart -eq $rem -and $item.Importance -eq $imp -and $item.BusyStatus -eq $busy) { continue }
        if ($isNew) { $item = $folder.Items.Add(1) }   # olAppointmentItem, in our calendar
        $item.AllDayEvent = $allDay
        $item.Start = $start
        $item.End = $end
        $item.Subject = [string]$ev.subject
        $item.Location = [string]$ev.location
        $item.Body = [string]$ev.body
        $item.ReminderSet = $true
        $item.ReminderMinutesBeforeStart = $rem
        $item.Importance = $imp
        $item.BusyStatus = $busy
        $item.Categories = 'Fallkasten'
        if ($isNew) { $item.PropertyAccessor.SetProperty($PROP, $id) }
        $item.Save()
        if ($isNew) { $created++ } else { $updated++ }
      } catch { $errors += "$($ev.subject) : $($_.Exception.Message)" }
    }
    # appointments whose agenda note is no longer active (done, postponed, deleted)
    foreach ($k in @($existing.Keys)) {
      if ($wanted.ContainsKey($k)) { continue }
      try { $existing[$k].Delete(); $deleted++ } catch { $errors += "$k : $($_.Exception.Message)" }
    }
    Write-Result @{ status = 'ok'; folderPath = [string]$folder.FolderPath; created = $created; updated = $updated; deleted = $deleted; errors = $errors }
    exit 0
  }

  # ---- prepare ----
  $ol = Get-RunningOutlook
  if (-not $ol) { $ol = New-Object -ComObject Outlook.Application }
  $ns = $ol.GetNamespace('MAPI')
  $start = Get-Date

  $mail = $ol.CreateItem(0)            # olMailItem, default account
  foreach ($a in @($req.to)) { if ($a) { $r = $mail.Recipients.Add([string]$a); $r.Type = 1 } }
  foreach ($a in @($req.cc)) { if ($a) { $r = $mail.Recipients.Add([string]$a); $r.Type = 2 } }
  [void]$mail.Recipients.ResolveAll()
  $mail.Subject = [string]$req.subject
  foreach ($f in @($req.attachments)) { if ($f) { [void]$mail.Attachments.Add([string]$f) } }
  $mail.PropertyAccessor.SetProperty($PROP, [string]$req.id)

  # Display first so that Outlook inserts the default signature, then put our
  # text right after <body>, above the signature.
  $mail.Display($false)
  $current = [string]$mail.HTMLBody
  $re = New-Object System.Text.RegularExpressions.Regex('(<body[^>]*>)', 'IgnoreCase')
  if ($re.IsMatch($current)) {
    $mail.HTMLBody = $re.Replace($current, ('$1' + ([string]$req.html).Replace('$', '$$')), 1)
  } else {
    $mail.HTMLBody = [string]$req.html + $current
  }

  $sentFolder = $ns.GetDefaultFolder(5)
  $outbox = $ns.GetDefaultFolder(4)    # olFolderOutbox
  $deadline = $start.AddMinutes([double]$req.waitMinutes)
  $closedAt = $null

  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 3
    if (-not $closedAt) {
      # After Send (or close without saving) the item object becomes invalid.
      try { $null = $mail.Subject } catch { $closedAt = Get-Date }
    }
    if ($closedAt) {
      $it = Find-ById $sentFolder $req.id $start.AddMinutes(-1) 'SentOn'
      if ($it) { Write-Result (Get-SentResult $it $req); exit 0 }
      $inOutbox = Find-InOutbox $outbox $req.id
      if (-not $inOutbox -and ((Get-Date) - $closedAt).TotalSeconds -gt 90) {
        Write-Result @{ status = 'not_sent'; id = $req.id }
        exit 0
      }
    }
  }
  Write-Result @{ status = 'pending'; id = $req.id }
  exit 0
}
catch {
  Write-Result @{ status = 'error'; message = $_.Exception.Message }
  exit 1
}
