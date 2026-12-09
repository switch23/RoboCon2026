# サーバを1コマンドで起動する（Windows PowerShell 5.1 以降）
#
#   .\start.ps1                       通常の起動
#   .\start.ps1 -DryRun               何も変更せず、やることだけを表示する
#   .\start.ps1 -UseIp                QRコードと案内のアドレスを、.local ではなくIPにする
#   .\start.ps1 -Ip 192.168.43.10     使うIPアドレスを指定する
#   .\start.ps1 -Env ACTIVITY_THRESHOLD=0.5,WARMUP_MS=500    環境変数を足して起動する
#
# 行うこと:
#   1. Node.js と mkcert の確認（無ければ winget で入れる）
#   2. サーバ証明書の用意（PC名・IPが変わったときは作り直す。認証局は作り直さない）
#   3. ファイアウォール・ネットワーク種別の診断（警告だけ。規則は作らない）
#   4. 環境変数を設定して node main.mjs を起動
#
# ※ このファイルは「BOM付きUTF-8」で保存すること（日本語が Windows PowerShell 5.1 で文字化けするため）。

[CmdletBinding()]
param(
    [switch]$DryRun,
    [switch]$UseIp,
    [string]$Ip,
    [string[]]$Env
)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

function Write-Step($message) { Write-Host "[..] $message" -ForegroundColor Cyan }
function Write-Ok($message)   { Write-Host "[OK] $message" -ForegroundColor Green }
function Write-Warn($message) { Write-Host "[!!] $message" -ForegroundColor Yellow }
function Write-Plan($message) { Write-Host "[DRY] $message" -ForegroundColor DarkGray }

function Update-PathFromRegistry {
    # winget で入れた直後のコマンドを、現在のプロセスで使えるようにする
    $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
    $user = [Environment]::GetEnvironmentVariable('Path', 'User')
    $env:Path = "$machine;$user"
}

function Invoke-Native {
    # 標準エラーに書くネイティブコマンドを、PowerShell 5.1 で例外にせずに実行する
    param([string]$File, [string[]]$Arguments)
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $File @Arguments 2>&1 | ForEach-Object { Write-Host "     $_" }
        return $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previous
    }
}

function Confirm-Tool {
    param([string]$Command, [string]$WingetId)
    if (Get-Command $Command -ErrorAction SilentlyContinue) {
        Write-Ok "$Command を確認しました"
        return
    }
    if ($DryRun) {
        Write-Plan "$Command が無いため、実行時に winget install $WingetId を行います"
        return
    }
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
        throw "$Command が見つからず、winget も使えません。手動で $WingetId を入れてください。"
    }
    Write-Step "$Command を winget で入れます"
    $code = Invoke-Native 'winget' @('install', '--id', $WingetId, '-e', '--accept-package-agreements', '--accept-source-agreements')
    Update-PathFromRegistry
    if (-not (Get-Command $Command -ErrorAction SilentlyContinue)) {
        throw "$Command を入れましたが、見つかりません（winget の終了コード $code）。PowerShell を開き直して再実行してください。"
    }
    Write-Ok "$Command を入れました"
}

# --- 引数の環境変数（KEY=VALUE）を先に反映する -----------------------------------
# start.cmd 経由（powershell -File）だと、A=1,B=2 が1つの文字列で届くので、カンマでも分ける。
foreach ($pair in ($Env | ForEach-Object { $_ -split ',' } | Where-Object { $_ })) {
    $index = $pair.IndexOf('=')
    if ($index -lt 1) { throw "-Env は KEY=VALUE の形で指定してください: $pair" }
    $key = $pair.Substring(0, $index)
    $value = $pair.Substring($index + 1)
    Set-Item -LiteralPath "Env:$key" -Value $value
    Write-Ok "環境変数 $key=$value"
}

$httpPort = if ($env:HTTP_PORT) { $env:HTTP_PORT } else { '8000' }
$httpsPort = if ($env:HTTPS_PORT) { $env:HTTPS_PORT } else { '8443' }

# --- 1. ツールの確認 ----------------------------------------------------------
Write-Step 'Node.js と mkcert を確認します'
Confirm-Tool 'node' 'OpenJS.NodeJS.LTS'
Confirm-Tool 'mkcert' 'FiloSottile.mkcert'

if (Get-Command node -ErrorAction SilentlyContinue) {
    $nodeVersion = (& node --version).TrimStart('v')
    if ([int]($nodeVersion.Split('.')[0]) -lt 18) {
        throw "Node.js $nodeVersion は古すぎます。18 以上が必要です。"
    }
}

# --- 2. IPアドレスとホスト名 ---------------------------------------------------
Write-Step 'PCのアドレスを調べます'
$hostName = "$($env:COMPUTERNAME.ToLower()).local"

$candidates = @(Get-NetIPConfiguration -ErrorAction SilentlyContinue | Where-Object {
        $_.IPv4DefaultGateway -ne $null -and
        $_.IPv4Address -ne $null -and
        $_.NetAdapter.Status -eq 'Up' -and
        $_.InterfaceDescription -notmatch 'Hyper-V|Virtual|VMware|VPN|Loopback|TAP'
    } | ForEach-Object {
        [pscustomobject]@{
            Ip    = $_.IPv4Address[0].IPAddress
            Alias = $_.InterfaceAlias
            Index = $_.InterfaceIndex
        }
    })

$selected = $null
if ($Ip) {
    $selected = $candidates | Where-Object { $_.Ip -eq $Ip } | Select-Object -First 1
    if (-not $selected) { $selected = [pscustomobject]@{ Ip = $Ip; Alias = '(指定)'; Index = $null } }
} elseif ($candidates.Count -ge 1) {
    $selected = $candidates[0]
    if ($candidates.Count -gt 1) {
        Write-Warn "IPv4の候補が複数あります。先頭を使います。違う場合は -Ip で指定してください。"
        $candidates | ForEach-Object { Write-Host "     $($_.Ip)  ($($_.Alias))" }
    }
}

if ($selected) {
    Write-Ok "IPアドレス: $($selected.Ip) ($($selected.Alias))"
    $pcIp = $selected.Ip
} else {
    Write-Warn 'ネットワークに接続していないようです。IPアドレスは証明書に入れません（-Ip で指定もできます）。'
    $pcIp = $null
}
Write-Ok "ホスト名: $hostName"

# --- 3. 証明書 ----------------------------------------------------------------
Write-Step 'サーバ証明書を確認します'
$certDir = Join-Path $env:LOCALAPPDATA 'robocon-server\certs'
$certFile = Join-Path $certDir 'server.pem'
$keyFile = Join-Path $certDir 'server-key.pem'
$namesFile = Join-Path $certDir 'names.txt'

$names = @($hostName, 'localhost', '127.0.0.1', '::1')
if ($pcIp) { $names += $pcIp }
$namesText = ($names | Sort-Object) -join "`n"

$needsCert = $true
if ((Test-Path -LiteralPath $certFile) -and (Test-Path -LiteralPath $keyFile) -and (Test-Path -LiteralPath $namesFile)) {
    $saved = (Get-Content -LiteralPath $namesFile -Raw).Trim() -replace "`r", ''
    if ($saved -eq $namesText) { $needsCert = $false }
}

if (-not $needsCert) {
    Write-Ok "証明書は最新です（$certDir）"
} elseif ($DryRun) {
    Write-Plan "証明書を作成します: $($names -join ' ')"
    Write-Plan "保存先: $certDir"
} else {
    Write-Step "証明書を作成します: $($names -join ' ')"
    New-Item -ItemType Directory -Force -Path $certDir | Out-Null
    $mkcertArgs = @('-cert-file', $certFile, '-key-file', $keyFile) + $names
    $code = Invoke-Native 'mkcert' $mkcertArgs
    if ($code -ne 0) { throw "mkcert が失敗しました（終了コード $code）" }
    [IO.File]::WriteAllText($namesFile, $namesText, (New-Object Text.UTF8Encoding($false)))
    Write-Ok '証明書を作成しました（認証局は既存のものを再利用します）'
}

$caRoot = if ($env:CAROOT) { $env:CAROOT } else { Join-Path $env:LOCALAPPDATA 'mkcert' }
if (-not (Test-Path -LiteralPath (Join-Path $caRoot 'rootCA.pem'))) {
    if ($DryRun) {
        Write-Plan '認証局(rootCA.pem)がまだ無いため、証明書の作成時に新しく作られます'
    }
} else {
    Write-Ok "認証局: $caRoot"
}

# --- 4. ファイアウォールとネットワークの診断（警告のみ） ---------------------------
Write-Step 'ネットワークとファイアウォールを診断します'
$warned = $false

if ($selected -and $selected.Index) {
    try {
        $profileInfo = Get-NetConnectionProfile -InterfaceIndex $selected.Index -ErrorAction Stop
        if ($profileInfo.NetworkCategory -eq 'Public') {
            $warned = $true
            Write-Warn "ネットワーク「$($profileInfo.Name)」が『パブリック』です。iPhoneやPiDogから届かない可能性があります。"
            Write-Host "     管理者のPowerShellで次のどちらかを実行してください。"
            Write-Host "       Set-NetConnectionProfile -InterfaceIndex $($selected.Index) -NetworkCategory Private"
            Write-Host "       New-NetFirewallRule -DisplayName 'RoboCon server' -Direction Inbound -Protocol TCP -LocalPort $httpPort,$httpsPort -Action Allow -Profile Public"
        } else {
            Write-Ok "ネットワーク種別: $($profileInfo.NetworkCategory)"
        }
    } catch {
        Write-Warn "ネットワーク種別を取得できませんでした: $($_.Exception.Message)"
    }
}

try {
    $nodePath = $null
    $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
    if ($nodeCommand) { $nodePath = $nodeCommand.Source }

    # 該当する規則が0件のときも例外になるため、SilentlyContinue にする（権限不足の失敗は読み取りでは起きない）
    $blockRules = @(Get-NetFirewallRule -Direction Inbound -Action Block -Enabled True -ErrorAction SilentlyContinue)
    foreach ($rule in $blockRules) {
        $ports = @(($rule | Get-NetFirewallPortFilter).LocalPort)
        $program = ($rule | Get-NetFirewallApplicationFilter).Program
        $portHit = ($ports -contains $httpPort) -or ($ports -contains $httpsPort)
        $nodeHit = $nodePath -and $program -and ($program -ieq $nodePath)
        if ($portHit -or $nodeHit) {
            $warned = $true
            Write-Warn "受信を遮断する規則があります: 「$($rule.DisplayName)」（プロファイル: $($rule.Profile)）"
            Write-Host "     ダイアログで『キャンセル』を押した場合に作られます。管理者のPowerShellで、規則を無効化または削除してください。"
            Write-Host "       Disable-NetFirewallRule -Name '$($rule.Name)'"
        }
    }
    if (-not $warned) { Write-Ok '受信を遮断する規則は見つかりませんでした' }
} catch {
    Write-Warn "ファイアウォールの規則を調べられませんでした: $($_.Exception.Message)"
}

Write-Host '     初回の起動時にWindowsのダイアログが出たら、プライベート ネットワークで『許可』を選んでください。'

# --- 5. 環境変数の設定と案内 ---------------------------------------------------
$env:CERT_FILE = $certFile
$env:KEY_FILE = $keyFile
if ($UseIp -and $pcIp) {
    $env:PUBLIC_HOST = $pcIp
} elseif ($UseIp) {
    throw '-UseIp を指定しましたが、IPアドレスが分かりません。-Ip で指定してください。'
}

$publicHost = if ($env:PUBLIC_HOST) { $env:PUBLIC_HOST } else { $hostName }

Write-Host ''
Write-Host '=== 接続先 ===' -ForegroundColor White
Write-Host "  証明書の配布 (iPhoneのSafari): http://${publicHost}:$httpPort/setup"
Write-Host "  スマホのページ               : https://${publicHost}:$httpsPort/phone"
Write-Host "  発表者の画面                 : http://${publicHost}:$httpPort/presenter/"
if ($pcIp -and $publicHost -ne $pcIp) {
    Write-Host "  予備 (IPで開く)              : https://${pcIp}:$httpsPort/phone   （-UseIp でQRもIPにできます）"
}
Write-Host ''
Write-Host '=== PiDog側 (Raspberry Pi) ===' -ForegroundColor White
Write-Host "  sudo PIDOG_EVENT_API_BASE_URL=http://${publicHost}:$httpPort python3 main.py"
Write-Host ''

if ($DryRun) {
    Write-Plan '-DryRun のため、サーバは起動しません'
    exit 0
}

Write-Step 'サーバを起動します（止めるときは Ctrl+C）'
& node main.mjs
exit $LASTEXITCODE
