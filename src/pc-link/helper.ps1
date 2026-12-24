# Ampbo PC Link: a small helper for Windows. It tells your board in Ampbo what your PC knows:
# the song that plays, and how busy the PC is. Ampbo starts it when you press "Link my PC".
#
# What it does:
#  - It waits on this computer only (localhost), for the Ampbo web page it was downloaded from. Other pages are refused.
#  - It reads only what you ticked in Ampbo, and only while Ampbo is linked. It cannot be told to do anything else.
#  - It shows an icon next to the clock. It closes itself when Ampbo is away for 5 minutes.
#  - It lives in one folder: %LOCALAPPDATA%\Ampbo PC Link. Right-click the icon and choose "Remove from this PC" to delete it.
#
# This file has only plain English letters, so that every Windows reads it the same.

$ErrorActionPreference = 'Stop'
$Version = 1
$Site = '__AMPBO_SITE__'
$Port = 28765
$IdleMinutes = 5
$Name = 'Ampbo PC Link'
$Folder = Join-Path $env:LOCALAPPDATA $Name
$Script = Join-Path $Folder 'pc-link.ps1'
$Sites = Join-Path $Folder 'allowed-sites.txt'
$RunName = 'Local\AmpboPcLink'
$StopName = 'Local\AmpboPcLinkStop'
$Link = 'HKCU:\Software\Classes\ampbo-link'
# the same things of the helper from before the app was renamed
$Old = @{ Folder = Join-Path $env:LOCALAPPDATA 'Diodebench PC Link'; RunName = 'Local\DiodebenchPcLink'; StopName = 'Local\DiodebenchPcLinkStop'; Link = 'HKCU:\Software\Classes\diodebench-link' }
$Utf8 = New-Object System.Text.UTF8Encoding($false)

Add-Type -AssemblyName System.Windows.Forms, System.Drawing, System.Runtime.WindowsRuntime
[System.Windows.Forms.Application]::EnableVisualStyles()

function Show-Message([string]$Text, [string]$Buttons = 'OK', [string]$Icon = 'Information') {
  # a window of its own keeps the message in front of the browser
  $front = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false }
  try { [System.Windows.Forms.MessageBox]::Show($front, $Text, $Name, $Buttons, $Icon) } finally { $front.Dispose() }
}

function Get-AllowedSites {
  if (Test-Path -LiteralPath $Sites) { @(Get-Content -LiteralPath $Sites | ForEach-Object { $_.Trim() } | Where-Object { $_ }) } else { @() }
}

function Remove-PcLink([string]$From = $Folder, [string]$Key = $Link) {
  if (Test-Path -LiteralPath $Key) { Remove-Item -LiteralPath $Key -Recurse -Force }
  foreach ($file in 'pc-link.ps1', 'allowed-sites.txt') { $path = Join-Path $From $file; if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force } }
  # only an empty folder is removed: nothing of yours can be in the way
  if ((Test-Path -LiteralPath $From) -and -not (Get-ChildItem -LiteralPath $From -Force)) { Remove-Item -LiteralPath $From -Force }
}

# Stops the helper with the old name, waits until it is gone (both use the same port), and removes it.
function Remove-OldPcLink {
  try { [void][System.Threading.EventWaitHandle]::OpenExisting($Old.StopName).Set() } catch { }
  $running = New-Object System.Threading.Mutex($false, $Old.RunName)
  try { if ($running.WaitOne(3000)) { $running.ReleaseMutex() } } catch [System.Threading.AbandonedMutexException] { $running.ReleaseMutex() }
  Remove-PcLink $Old.Folder $Old.Link
}

# ---------- setting up: when you open the downloaded file ----------

function Install-PcLink([string]$Code) {
  if ($Site -notmatch '^https?://[A-Za-z0-9.\-\[\]:]+$') { [void](Show-Message 'This file is not complete. Please download it again from Ampbo.' 'OK' 'Error'); return }
  $text = "Link this PC with your board in Ampbo?`n`n" +
    "The page $Site can then ask this PC for:`n" +
    "   - the song that plays (title and artist)`n   - how busy the PC is`n`n" +
    "It cannot see your files or do anything on this PC.`n" +
    "You can remove it at any time: right-click its icon next to the clock."
  if ((Show-Message $text 'YesNo' 'Question') -ne 'Yes') { return }
  [void](New-Item -ItemType Directory -Force -Path $Folder)
  [IO.File]::WriteAllText($Script, $Code, $Utf8)
  [IO.File]::WriteAllLines($Sites, [string[]]@(@(Get-AllowedSites) + $Site | Select-Object -Unique), $Utf8)
  # Links that start with ampbo-link: open this helper. The text of the link is not passed on.
  $shell = Join-Path $PSHOME 'powershell.exe'
  [void](New-Item -Path "$Link\shell\open\command" -Force)
  Set-ItemProperty -LiteralPath $Link -Name '(default)' -Value "URL:$Name"
  Set-ItemProperty -LiteralPath $Link -Name 'URL Protocol' -Value ''
  Set-ItemProperty -LiteralPath "$Link\shell\open\command" -Name '(default)' -Value "`"$shell`" -NoProfile -ExecutionPolicy RemoteSigned -STA -WindowStyle Hidden -File `"$Script`""
  # an older one that still runs makes room for this one
  try { [void][System.Threading.EventWaitHandle]::OpenExisting($StopName).Set() } catch { }
  try { Remove-OldPcLink } catch { }
  Start-Process -FilePath $shell -WindowStyle Hidden -ArgumentList '-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-STA', '-WindowStyle', 'Hidden', '-File', "`"$Script`""
}

# ---------- what the PC knows ----------

$media = $null
$waitFor = @{}

# Waits for an answer of Windows (these calls are not made for PowerShell).
function Wait-Windows($Operation, [type]$Type) {
  if (-not $waitFor[$Type]) {
    $any = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
      $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    } | Select-Object -First 1
    $waitFor[$Type] = $any.MakeGenericMethod($Type)
  }
  $task = $waitFor[$Type].Invoke($null, @($Operation))
  if ($task.Wait(2000)) { $task.Result }
}

# The song Windows shows on its volume and lock screen: from the browser (YouTube too), Spotify and other players.
function Get-Song {
  $none = @{ title = ''; artist = ''; playing = $false }
  if (-not $script:media) {
    $manager = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
    [void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
    $script:media = Wait-Windows ($manager::RequestAsync()) $manager
  }
  if (-not $script:media) { return $none }
  # a player that plays now comes before the one that was used last
  $playing = { "$($_.GetPlaybackInfo().PlaybackStatus)" -eq 'Playing' }
  $player = @($script:media.GetSessions()) | Where-Object $playing | Select-Object -First 1
  if (-not $player) { $player = $script:media.GetCurrentSession() }
  if (-not $player) { return $none }
  $about = Wait-Windows ($player.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
  if (-not $about) { return $none }
  @{ title = "$($about.Title)"; artist = "$($about.Artist)"; playing = "$($player.GetPlaybackInfo().PlaybackStatus)" -eq 'Playing' }
}

$counter = $null
function Get-Load {
  if (-not $script:counter) {
    $script:counter = New-Object System.Diagnostics.PerformanceCounter('Processor', '% Processor Time', '_Total')
    [void]$script:counter.NextValue() # the first value is always 0
    return $null
  }
  [int][math]::Round([math]::Min(100, $script:counter.NextValue()))
}

# ---------- running: when Ampbo is linked ----------

$pages = New-Object System.Collections.ArrayList
$never = [Threading.CancellationToken]::None

function Send-Page($Page, $Message) {
  $bytes = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $Message -Compress))
  try {
    if (-not $Page.socket.SendAsync((New-Object 'ArraySegment[byte]' (, $bytes)), 'Text', $true, $never).Wait(2000)) { $Page.socket.Abort() }
  } catch { $Page.socket.Abort() }
}

function Receive-Page($Page) {
  $Page.reading = $Page.socket.ReceiveAsync((New-Object 'ArraySegment[byte]' (, $Page.buffer)), $never)
}

# A page asks to be linked. Only Ampbo itself may (a browser always tells which page is asking), and only from this computer.
function Open-Page($Context) {
  $origin = $Context.Request.Headers['Origin']
  $here = [System.Net.IPAddress]::IsLoopback($Context.Request.RemoteEndPoint.Address)
  if (-not $here -or -not $Context.Request.IsWebSocketRequest -or -not $origin -or (Get-AllowedSites) -cnotcontains $origin) {
    $Context.Response.StatusCode = 403
    $Context.Response.Close()
    return
  }
  $socket = $Context.AcceptWebSocketAsync('ampbo-link').Result.WebSocket
  $page = @{ socket = $socket; buffer = (New-Object byte[] 1024); reading = $null; want = @(); song = ''; load = -1 }
  [void]$pages.Add($page)
  Send-Page $page @{ hello = $Version }
  Receive-Page $page
}

# The page says what it wants to know, for example {"want":["song"]}. There are no other messages.
function Read-Page($Page) {
  if (-not $Page.reading.IsCompleted) { return }
  try {
    $got = $Page.reading.Result
    if ("$($got.MessageType)" -eq 'Close') { $Page.socket.Abort(); return }
    if (-not $got.EndOfMessage) { $Page.socket.Abort(); return }
    $message = ConvertFrom-Json ([Text.Encoding]::UTF8.GetString($Page.buffer, 0, $got.Count))
    $Page.want = @($message.want | Where-Object { $_ -in 'song', 'load' })
    $Page.song = ''
    $Page.load = -1
    Receive-Page $Page
  } catch { $Page.socket.Abort() }
}

function Update-Pages {
  if (@($pages | Where-Object { $_.want -contains 'song' })) {
    try { $song = Get-Song } catch { $script:media = $null; $song = @{ title = ''; artist = ''; playing = $false } }
    $key = "$($song.playing)`n$($song.title)`n$($song.artist)"
    foreach ($page in @($pages)) { if ($page.want -contains 'song' -and $page.song -cne $key) { $page.song = $key; Send-Page $page @{ song = $song } } }
  }
  if (@($pages | Where-Object { $_.want -contains 'load' }) -and ($script:turn % 2) -eq 0) {
    try { $load = Get-Load } catch { $script:counter = $null; $load = $null }
    if ($null -ne $load) { foreach ($page in @($pages)) { if ($page.want -contains 'load' -and $page.load -ne $load) { $page.load = $load; Send-Page $page @{ load = $load } } } }
  }
  $script:turn++
}

function Start-PcLink {
  # only one runs at a time; one that was told to stop needs a moment
  $only = New-Object System.Threading.Mutex($false, $RunName)
  try { if (-not $only.WaitOne(3000)) { return } } catch [System.Threading.AbandonedMutexException] { }
  $stop = New-Object System.Threading.EventWaitHandle($false, 'AutoReset', $StopName)
  $listener = New-Object System.Net.HttpListener
  $listener.Prefixes.Add("http://localhost:$Port/")
  $listener.Start()

  $icon = New-Object System.Windows.Forms.NotifyIcon
  # the logo: a chip with six pins, drawn like public/favicon.svg (24 x 24)
  $picture = New-Object System.Drawing.Bitmap 32, 32
  $draw = [System.Drawing.Graphics]::FromImage($picture)
  $draw.SmoothingMode = 'AntiAlias'
  $draw.ScaleTransform(32 / 24, 32 / 24)
  $green = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(15, 95, 92))
  $light = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(246, 241, 231))
  $gold = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(242, 193, 78))
  $draw.FillRectangle($green, -1, -1, 26, 26)
  foreach ($x in 8, 11.25, 14.5) { foreach ($y in 3, 18) { $draw.FillRectangle($gold, [single]$x, [single]$y, [single]1.5, [single]3) } }
  $draw.FillRectangle($light, 6, 6, 12, 12)
  $draw.FillRectangle($green, [single]9.5, [single]9.5, [single]5, [single]5)
  $icon.Icon = [System.Drawing.Icon]::FromHandle($picture.GetHicon())
  $icon.Text = $Name
  $menu = New-Object System.Windows.Forms.ContextMenuStrip
  $status = $menu.Items.Add('Waiting for Ampbo')
  $status.Enabled = $false
  [void]$menu.Items.Add('-')
  $menu.Items.Add('Stop the link').add_Click({ [System.Windows.Forms.Application]::Exit() })
  $menu.Items.Add('Remove from this PC').add_Click({
      if ((Show-Message 'Remove Ampbo PC Link from this PC?' 'YesNo' 'Question') -eq 'Yes') { Remove-PcLink; [System.Windows.Forms.Application]::Exit() }
    })
  $icon.ContextMenuStrip = $menu
  $icon.Visible = $true

  $script:asking = $listener.GetContextAsync()
  $script:turn = 0
  $script:seen = Get-Date
  $timer = New-Object System.Windows.Forms.Timer -Property @{ Interval = 100 }
  $script:ticks = 0
  $timer.add_Tick({
      try {
        if ($script:asking.IsCompleted) {
          $asked = $script:asking
          $script:asking = $listener.GetContextAsync()
          try { Open-Page $asked.Result } catch { }
        }
        foreach ($page in @($pages)) { Read-Page $page }
        foreach ($page in @($pages)) { if ("$($page.socket.State)" -ne 'Open') { $page.socket.Dispose(); $pages.Remove($page) } }
        if ($pages.Count) { $script:seen = Get-Date }
        $status.Text = if ($pages.Count) { 'Linked with Ampbo' } else { 'Waiting for Ampbo' }
        if ($script:ticks++ % 10 -eq 0) { Update-Pages }
        if ($stop.WaitOne(0) -or ((Get-Date) - $script:seen).TotalMinutes -ge $IdleMinutes) { [System.Windows.Forms.Application]::Exit() }
      } catch { }
    })
  $timer.Start()
  try { [System.Windows.Forms.Application]::Run() } finally {
    $timer.Stop()
    foreach ($page in @($pages)) { $page.socket.Abort() }
    $listener.Close()
    $icon.Visible = $false
    $icon.Dispose()
    $only.ReleaseMutex()
  }
}

try {
  if ($env:AMPBO_SETUP) {
    $text = [IO.File]::ReadAllText($env:AMPBO_SETUP)
    $env:AMPBO_SETUP = ''
    # the first lines of the downloaded file only start PowerShell
    Install-PcLink $text.Substring($text.IndexOf('#>') + 2).TrimStart()
  } else { Start-PcLink }
} catch {
  [void](Show-Message "Ampbo PC Link does not work here: $($_.Exception.Message)" 'OK' 'Error')
}
