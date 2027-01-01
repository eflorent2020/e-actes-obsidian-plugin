<#
  outlook-envoi.ps1 - used by the Obsidian plugin "alex-app.fr".

  This script NEVER sends an email by itself. It only:
    - prepare : opens a pre-filled Outlook compose window (recipients, subject,
                body, attachments, default signature) and then waits until the
                USER clicks Send in Outlook. Once the message shows up in Sent
                Items, it saves a .msg copy and reports the sending date.
                With "toSendFolder" (e.g. "A envoyer"), the message is first
                saved as a draft in that folder (created under the default
                mailbox if missing): closing the window without sending keeps
                it there, ready to be sent later ("check" finds it then).
                With "reply" (answer to an email of the vault), the message is
                created by Outlook as a real reply to the original email, found
                in Outlook by its Message-ID (Inbox, Sent Items, import folder
                and its "imported" sub-folder) or opened from its original.msg:
                same conversation in Outlook, In-Reply-To / References headers
                for the recipient. Original not found: a new message carrying
                these headers (MAPI properties).
    - check   : looks in Sent Items for messages prepared earlier (read-only,
                only if Outlook is already running), and saves their .msg copy.
    - import  : copies every email of a given Outlook folder (e.g. EXPORT) into
                the vault inbox: one folder per email (shape of a correspondence)
                with original.msg and the attachments, flat (images embedded in
                the body and attachments of attached emails too). An attachment
                that cannot be saved (cloud attachment) is reported, the email
                is still imported. Each imported
                email is then MOVED to a sub-folder (e.g. EXPORT/Importes) of
                the source folder. Nothing is deleted, nothing is sent.
                The plugin writes the Markdown note from the returned data.
    - folders : creates the mail folders used by the plugin if they are
                missing: the import folder (searched in all accounts, else
                created at the root of the default mailbox), its "imported"
                sub-folder and the "to send" folder. Never renames or deletes.
                Without "launch", does nothing if Outlook is not running.
    - calendar: synchronises the vault agenda into a dedicated sub-calendar of
                the default calendar (e.g. "alex-app.fr"): creates,
                updates and removes ONLY the appointments it created itself
                (recognised by a hidden property). Never sends invitations.
                Without "launch", does nothing if Outlook is not running.

  Requires classic Outlook for Windows (COM). The default account is used.
  Input and output are JSON files whose paths are given by the plugin.
#>
param(
  [Parameter(Mandatory)][ValidateSet('prepare', 'check', 'import', 'calendar', 'folders')][string]$Mode,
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

# Copy of the sent message, in the correspondence folder: $name (e.g. original.msg), then "original (2).msg"...
function Save-MsgCopy($item, [string]$dir, [string]$name) {
  if (-not $dir) { return $null }
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
  if (-not $name) { $name = 'original.msg' }
  $path = Get-UniquePath $dir $name
  $item.SaveAs($path, 9)  # 9 = olMSGUnicode
  return $path
}

function Get-SentResult($item, $req) {
  $sentOn = [datetime]$item.SentOn
  $msg = $null
  try { $msg = Save-MsgCopy $item $req.msgDir ([string]$req.msgName) } catch { $msg = $null }
  return @{ status = 'sent'; id = $req.id; sentOn = $sentOn.ToString('yyyy-MM-ddTHH:mm:ss'); msgPath = $msg }
}

# ---------------------------------------------------------------- reply helpers

$PR_INTERNET_MESSAGE_ID = 'http://schemas.microsoft.com/mapi/proptag/0x1035001F'
$PR_IN_REPLY_TO_ID = 'http://schemas.microsoft.com/mapi/proptag/0x1042001F'
$PR_INTERNET_REFERENCES = 'http://schemas.microsoft.com/mapi/proptag/0x1039001F'

# Message carrying this Message-ID in a folder (DASL filter on PR_INTERNET_MESSAGE_ID), else $null.
function Find-ByMessageId($folder, [string]$mid) {
  if (-not $folder -or -not $mid) { return $null }
  try {
    $filter = '@SQL="' + $PR_INTERNET_MESSAGE_ID + '" = ''' + $mid.Replace("'", "''") + ''''
    $found = $folder.Items.Restrict($filter)
    if ($found.Count -gt 0) { return $found.Item(1) }
  } catch {}
  return $null
}

# Original email of a reply: in Outlook (by Message-ID, or by EntryID for an email imported without Message-ID),
# else opened from its original.msg. Returns @{ item; shared } ($shared: opened from the file, to close), or $null.
function Find-Original($ns, $reply) {
  $mid = [string]$reply.messageId
  if ($mid -and $mid -notmatch '@') {
    try { return @{ item = $ns.GetItemFromID($mid); shared = $false } } catch {}
  }
  if ($mid) {
    $folders = @($ns.GetDefaultFolder(6), $ns.GetDefaultFolder(5))   # Inbox, Sent Items
    if ([string]$reply.importFolder) {
      foreach ($store in $ns.Stores) {
        try { $f = Find-FolderByName $store.GetRootFolder() ([string]$reply.importFolder) 0 } catch { $f = $null }
        if ($f) {
          $folders += $f
          if ([string]$reply.doneSubfolder) { try { $folders += $f.Folders.Item([string]$reply.doneSubfolder) } catch {} }
          break
        }
      }
    }
    foreach ($f in $folders) {
      $it = Find-ByMessageId $f $mid
      if ($it) { return @{ item = $it; shared = $false } }
    }
  }
  $path = [string]$reply.msgPath
  if ($path -and (Test-Path -LiteralPath $path)) {
    try { return @{ item = $ns.OpenSharedItem($path); shared = $true } } catch {}
  }
  return $null
}

# In-Reply-To / References written on the message (used by Outlook when sending), if the Message-ID is a real one.
function Set-ReplyHeaders($mail, [string]$mid) {
  if ($mid -notmatch '@') { return }
  if ($mid -notmatch '^<') { $mid = "<$mid>" }
  try { $mail.PropertyAccessor.SetProperty($PR_IN_REPLY_TO_ID, $mid) } catch {}
  try {
    $refs = ''
    try { $refs = [string]$mail.PropertyAccessor.GetProperty($PR_INTERNET_REFERENCES) } catch {}
    if ($refs -notmatch [regex]::Escape($mid)) { $mail.PropertyAccessor.SetProperty($PR_INTERNET_REFERENCES, ("$refs $mid").Trim()) }
  } catch {}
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


# Free path in $dir for $name: "name.ext", then "name (2).ext"...
function Get-UniquePath([string]$dir, [string]$name) {
  $p = Join-Path $dir $name
  $j = 2
  while (Test-Path -LiteralPath $p) {
    $p = Join-Path $dir ('{0} ({1}){2}' -f [IO.Path]::GetFileNameWithoutExtension($name), $j, [IO.Path]::GetExtension($name)); $j++
  }
  return $p
}

# Saves the attachments of an item into $dir (images embedded in the body too, like any attachment). An attached email is
# saved as .msg and its own attachments are extracted too (up to 3 levels). An attachment that cannot be saved
# (cloud attachment, unreadable...) is recorded in $script:missing and does not stop the others.
function Save-Attachments($attachments, [string]$dir, [int]$depth) {
  foreach ($a in $attachments) {
    $label = [string]$a.FileName
    try {
      $n = Get-CleanName ([string]$a.FileName) 80
      if (-not $n) { $n = 'piece-jointe' }
      if ($a.Type -eq 5 -and -not $n.ToLower().EndsWith('.msg')) { $n += '.msg' }   # 5 = olEmbeddeditem
      $p = Get-UniquePath $dir $n
      $a.SaveAsFile($p)
      $script:atts += (Split-Path $p -Leaf)
      if ($a.Type -eq 5 -and $depth -lt 3) {
        $inner = $script:ns.OpenSharedItem($p)
        try { Save-Attachments $inner.Attachments $dir ($depth + 1) } finally { try { $inner.Close(1) } catch {} }   # 1 = olDiscard
      }
    } catch {
      $script:missing += ('{0} : {1}' -f $label, $_.Exception.Message)
    }
  }
}

function Get-DisplayName($o) {
  $e = ([string]$o.email).ToLower()
  if ($e -and $script:names.ContainsKey($e)) { return $script:names[$e] }
  if ($o.name) { return [string]$o.name }
  return $e
}

# Folder for prepared messages: found by name in the default mailbox, created at its root if missing.
function Get-ToSendFolder($ns, [string]$name) {
  $root = $ns.GetDefaultFolder(6).Parent    # olFolderInbox -> mailbox root
  $f = Find-FolderByName $root $name 0
  if (-not $f) { $f = $root.Folders.Add($name) }
  return $f
}

# True while an Outlook window shows the message carrying our id.
function Test-OpenInInspector($ol, [string]$id) {
  foreach ($insp in $ol.Inspectors) {
    try { if ((Get-LcmId $insp.CurrentItem) -eq $id) { return $true } } catch {}
  }
  return $false
}

# Import folder: searched by name in all accounts, else created at the root of the default mailbox.
# $script:createdFolders receives the names of the folders created.
function Get-ImportFolder($ns, [string]$name) {
  foreach ($store in $ns.Stores) {
    $f = Find-FolderByName $store.GetRootFolder() $name 0
    if ($f) { return $f }
  }
  $script:createdFolders += $name
  return $ns.GetDefaultFolder(6).Parent.Folders.Add($name)
}

function Ensure-SubFolder($parent, [string]$name, [string]$label) {
  try { $f = $parent.Folders.Item($name) } catch { $f = $null }
  if (-not $f) { $f = $parent.Folders.Add($name); $script:createdFolders += $label }
  return $f
}

function Move-ToDone($item) {
  if (-not $script:done) {
    $script:done = Ensure-SubFolder $script:src ([string]$script:req.doneSubfolder) ('{0}/{1}' -f $script:req.folderName, $script:req.doneSubfolder)
  }
  [void]$item.Move($script:done)
}

try {
  $req = Get-Content -LiteralPath $JsonPath -Raw -Encoding UTF8 | ConvertFrom-Json

  if ($Mode -eq 'import') {
    $ol = Get-RunningOutlook
    if (-not $ol) { Write-Result @{ status = 'outlook_closed' }; exit 0 }
    $ns = $ol.GetNamespace('MAPI')
    $script:createdFolders = @()
    $script:src = Get-ImportFolder $ns ([string]$req.folderName)   # created if missing (then empty)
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
        # name: "<date> <arrow> <address, 12 chars + ellipsis> - <subject>" (same as mailFolderName, src/imap-import.ts)
        # arrow: right = sent, left = received; address: sender, or first recipient for a sent email
        if ($isOut) { $addr = ''; if ($to.Count) { $addr = [string]$to[0].email; if (-not $addr) { $addr = [string]$to[0].name } } }
        else { $addr = $senderEmail; if (-not $addr) { $addr = [string]$it.SenderName } }
        $addr = Get-CleanName $addr 200
        if (-not $addr) { $addr = 'inconnu' }
        if ($addr.Length -gt 12) { $addr = $addr.Substring(0, 12).TrimEnd() + [char]0x2026 }
        if ($isOut) { $arrow = [char]0x2192 } else { $arrow = [char]0x2190 }
        $base = '{0} {1} {2}' -f $date, $arrow, $addr
        $subj = Get-CleanName ([string]$it.Subject) 60
        $folderName = $base
        if ($subj) { $folderName = "$base - $subj" }
        $dir = Join-Path $req.destRoot $folderName
        $k = 2
        while (Test-Path -LiteralPath $dir) { $dir = Join-Path $req.destRoot "$folderName ($k)"; $k++ }
        $folderName = Split-Path $dir -Leaf
        New-Item -ItemType Directory -Path $dir -Force | Out-Null

        $msgName = 'original.msg'
        $script:atts = @(); $script:missing = @()
        # pieces jointes vues par Outlook (compare par le plugin a celles enregistrees : ecart signale et journalise)
        $seen = 0
        try { $seen = [int]$it.Attachments.Count } catch {}
        if (([string]$it.MessageClass) -like 'IPM.Note.SMIME*') {
          $script:missing += 'smime'   # code : message en francais ecrit par le plugin (src/import.ts, SMIME_MISSING)
        }
        try {
          $it.SaveAs((Join-Path $dir $msgName), 9)
          Save-Attachments $it.Attachments $dir 0
        } catch {
          # incomplete sub-folder removed: the email stays in the import folder and is retried next time
          Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
          throw
        }

        $imported += @{
          messageId = $mid; folder = $folderName; msg = $msgName; attachments = $script:atts; missing = $script:missing; attachmentCount = $seen
          subject = [string]$it.Subject; senderName = [string]$it.SenderName; senderEmail = $senderEmail
          to = $to; cc = $cc; when = $when.ToString('yyyy-MM-ddTHH:mm:ss'); outgoing = $isOut; body = [string]$it.Body
        }
        Move-ToDone $it
      } catch {
        $errors += ('{0} : {1}' -f [string]$it.Subject, $_.Exception.Message)
      }
    }
    Write-Result @{ status = 'ok'; folderPath = [string]$script:src.FolderPath; imported = $imported; duplicates = $dup; ignored = $ignored; errors = $errors; createdFolders = $script:createdFolders }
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

  # ---- folders ----
  if ($Mode -eq 'folders') {
    $ol = Get-RunningOutlook
    if (-not $ol) {
      if ($req.launch) { $ol = New-Object -ComObject Outlook.Application }
      else { Write-Result @{ status = 'outlook_closed' }; exit 0 }
    }
    $ns = $ol.GetNamespace('MAPI')
    $script:createdFolders = @()
    if ([string]$req.folderName) {
      $src = Get-ImportFolder $ns ([string]$req.folderName)
      if ([string]$req.doneSubfolder) { $null = Ensure-SubFolder $src ([string]$req.doneSubfolder) ('{0}/{1}' -f $req.folderName, $req.doneSubfolder) }
    }
    if ([string]$req.toSendFolder) {
      $root = $ns.GetDefaultFolder(6).Parent
      if (-not (Find-FolderByName $root ([string]$req.toSendFolder) 0)) { $null = $root.Folders.Add([string]$req.toSendFolder); $script:createdFolders += [string]$req.toSendFolder }
    }
    Write-Result @{ status = 'ok'; created = $script:createdFolders }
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
        $item.Categories = 'alex-app.fr'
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

  # reply: real Outlook reply to the original email (same conversation), else a new message
  $mail = $null
  $html = [string]$req.html
  $threaded = 'none'
  if ($req.reply) {
    $orig = Find-Original $ns $req.reply
    if ($orig) {
      try {
        $mail = $orig.item.Reply()
        $threaded = $(if ($orig.shared) { 'msg' } else { 'outlook' })
        # Outlook quotes the original itself (below the signature): our text without its own quotation
        if ([string]$req.reply.htmlNoQuote) { $html = [string]$req.reply.htmlNoQuote }
      } catch { $mail = $null }
      if ($orig.shared) { try { $orig.item.Close(1) } catch {} }   # 1 = olDiscard
    }
  }
  if (-not $mail) { $mail = $ol.CreateItem(0) }   # olMailItem, default account
  if ($req.reply) {
    Set-ReplyHeaders $mail ([string]$req.reply.messageId)
    if ($threaded -eq 'none' -and [string]$req.reply.messageId -match '@') { $threaded = 'headers' }
  }
  while ($mail.Recipients.Count -gt 0) { $mail.Recipients.Remove(1) }   # a reply comes with the sender: ours replace it
  foreach ($a in @($req.to)) { if ($a) { $r = $mail.Recipients.Add([string]$a); $r.Type = 1 } }
  foreach ($a in @($req.cc)) { if ($a) { $r = $mail.Recipients.Add([string]$a); $r.Type = 2 } }
  [void]$mail.Recipients.ResolveAll()
  $mail.Subject = [string]$req.subject
  foreach ($f in @($req.attachments)) { if ($f) { [void]$mail.Attachments.Add([string]$f) } }
  $mail.PropertyAccessor.SetProperty($PROP, [string]$req.id)

  # Get the inspector (draft mode) or display (plain mode) first so that Outlook
  # inserts the default signature, then put our text right after <body>, above it.
  $toSendName = [string]$req.toSendFolder
  if ($toSendName) { $null = $mail.GetInspector } else { $mail.Display($false) }
  $current = [string]$mail.HTMLBody
  $re = New-Object System.Text.RegularExpressions.Regex('(<body[^>]*>)', 'IgnoreCase')
  if ($re.IsMatch($current)) {
    $mail.HTMLBody = $re.Replace($current, ('$1' + $html.Replace('$', '$$')), 1)
  } else {
    $mail.HTMLBody = $html + $current
  }
  if ($toSendName) {
    # draft kept in the "to send" folder until the user sends it
    $mail.Save()
    $mail = $mail.Move((Get-ToSendFolder $ns $toSendName))
    $mail.Display($false)
  }

  $sentFolder = $ns.GetDefaultFolder(5)
  $outbox = $ns.GetDefaultFolder(4)    # olFolderOutbox
  $deadline = $start.AddMinutes([double]$req.waitMinutes)
  $closedAt = $null

  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 3
    if (-not $closedAt) {
      # After Send the item object becomes invalid (also after closing an unsaved message).
      try { $null = $mail.Subject } catch { $closedAt = Get-Date }
    }
    if (-not $closedAt -and $toSendName -and -not (Test-OpenInInspector $ol $req.id)) {
      # draft window closed: sent (on its way to Outbox / Sent Items) or kept in the folder
      $closedAt = Get-Date
    }
    if ($closedAt) {
      $it = Find-ById $sentFolder $req.id $start.AddMinutes(-1) 'SentOn'
      if ($it) { $res = Get-SentResult $it $req; $res.threaded = $threaded; Write-Result $res; exit 0 }
      $inOutbox = Find-InOutbox $outbox $req.id
      if (-not $inOutbox -and ((Get-Date) - $closedAt).TotalSeconds -gt 90) {
        Write-Result @{ status = 'not_sent'; id = $req.id; kept = [bool]$toSendName; threaded = $threaded }
        exit 0
      }
    }
  }
  Write-Result @{ status = 'pending'; id = $req.id; threaded = $threaded }
  exit 0
}
catch {
  Write-Result @{ status = 'error'; message = $_.Exception.Message }
  exit 1
}
