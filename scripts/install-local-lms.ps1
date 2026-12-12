<#
.SYNOPSIS
    Builds, packages, and installs the MU-TH-UR 6000 Skin plugin into a local Windows LMS instance.

.DESCRIPTION
    Windows PowerShell 5.1 compatible helper script for lms-muthur-skin.
    Auto-detects Lyrion Music Server (9.x) and Logitech Media Server (8.x) plugin directories
    under C:\ProgramData, runs `npm run build` and `npm run package:plugin` unless -SkipBuild
    is passed, cleanly installs MuthurSkin into <PluginsDir>\MuthurSkin, and optionally
    restarts the LMS Windows service.

.PARAMETER PluginsDir
    Explicit path to the LMS third-party Plugins directory
    (e.g. C:\ProgramData\Lyrion\Cache\InstalledPlugins\Plugins).

.PARAMETER SkipBuild
    Skip `npm run build` and `npm run package:plugin`, installing from existing dist-plugin\MuthurSkin.

.PARAMETER RestartService
    Attempt to restart the local LMS Windows service (squeezesvc) after installation.

.EXAMPLE
    .\scripts\install-local-lms.ps1

.EXAMPLE
    .\scripts\install-local-lms.ps1 -SkipBuild -RestartService

.EXAMPLE
    .\scripts\install-local-lms.ps1 -PluginsDir "D:\LMSData\Cache\InstalledPlugins\Plugins"
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)]
    [string]$PluginsDir,

    [Parameter(Mandatory = $false)]
    [switch]$SkipBuild,

    [Parameter(Mandatory = $false)]
    [switch]$RestartService
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$PluginName = 'MuthurSkin'
$ProjectRoot = Split-Path -Parent $PSScriptRoot

function Test-IsAdministrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Resolve-LmsPluginsDir {
    param([string]$ExplicitDir)

    if (-not [string]::IsNullOrWhiteSpace($ExplicitDir)) {
        if (-not (Test-Path -LiteralPath $ExplicitDir)) {
            Write-Host "[install-local-lms] Creating specified plugins directory: $ExplicitDir" -ForegroundColor Yellow
            New-Item -ItemType Directory -Path $ExplicitDir -Force | Out-Null
        }
        return (Resolve-Path -LiteralPath $ExplicitDir).Path
    }

    $programData = $env:ProgramData
    if ([string]::IsNullOrWhiteSpace($programData)) {
        $programData = 'C:\ProgramData'
    }

    $candidates = @(
        @{
            Label      = 'Lyrion Music Server (9.x)'
            ParentDir  = Join-Path $programData 'Lyrion'
            PluginsDir = Join-Path $programData 'Lyrion\Cache\InstalledPlugins\Plugins'
        },
        @{
            Label      = 'Logitech Media Server / Squeezebox (8.x)'
            ParentDir  = Join-Path $programData 'Squeezebox'
            PluginsDir = Join-Path $programData 'Squeezebox\Cache\InstalledPlugins\Plugins'
        }
    )

    # First pass: prefer an existing InstalledPlugins\Plugins directory
    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate.PluginsDir -PathType Container) {
            Write-Host "[install-local-lms] Detected $($candidate.Label): $($candidate.PluginsDir)" -ForegroundColor Cyan
            return $candidate.PluginsDir
        }
    }

    # Second pass: parent LMS data directory exists, create Cache\InstalledPlugins\Plugins
    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate.ParentDir -PathType Container) {
            Write-Host "[install-local-lms] Detected $($candidate.Label) data dir; creating $($candidate.PluginsDir)" -ForegroundColor Cyan
            New-Item -ItemType Directory -Path $candidate.PluginsDir -Force | Out-Null
            return $candidate.PluginsDir
        }
    }

    # Third pass: check Windows registry for custom Lyrion/Squeezebox DataPath
    $regPaths = @(
        'HKLM:\SOFTWARE\Lyrion\server',
        'HKLM:\SOFTWARE\WOW6432Node\Lyrion\server',
        'HKLM:\SOFTWARE\Logitech\Squeezebox',
        'HKLM:\SOFTWARE\WOW6432Node\Logitech\Squeezebox'
    )
    foreach ($regPath in $regPaths) {
        if (Test-Path -LiteralPath $regPath) {
            $props = Get-ItemProperty -LiteralPath $regPath -ErrorAction SilentlyContinue
            if ($null -ne $props -and $props.PSObject.Properties['DataPath'] -and -not [string]::IsNullOrWhiteSpace($props.DataPath)) {
                $regPluginsDir = Join-Path $props.DataPath 'Cache\InstalledPlugins\Plugins'
                if (-not (Test-Path -LiteralPath $regPluginsDir)) {
                    New-Item -ItemType Directory -Path $regPluginsDir -Force | Out-Null
                }
                Write-Host "[install-local-lms] Detected LMS DataPath from registry: $regPluginsDir" -ForegroundColor Cyan
                return $regPluginsDir
            }
        }
    }

    throw "Could not auto-detect a local Lyrion/Squeezebox plugin directory under '$programData\Lyrion' or '$programData\Squeezebox'. Re-run with -PluginsDir <path>."
}

function Invoke-NpmStep {
    param(
        [string]$ScriptName,
        [string]$WorkingDir
    )

    Write-Host "[install-local-lms] Running npm run $ScriptName ..." -ForegroundColor Cyan
    Push-Location $WorkingDir
    try {
        & npm.cmd run $ScriptName
        if ($LASTEXITCODE -ne 0) {
            throw "npm run $ScriptName failed with exit code $LASTEXITCODE."
        }
    }
    finally {
        Pop-Location
    }
}

function Restart-LmsWindowsService {
    $svc = Get-Service -Name 'squeezesvc' -ErrorAction SilentlyContinue
    if ($null -eq $svc) {
        $svc = Get-Service | Where-Object {
            $_.Name -match '^(squeezesvc|lyrion|squeezebox|slimserver)' -or
            $_.DisplayName -match 'Lyrion Music Server|Logitech Media Server|Squeezebox Server'
        } | Select-Object -First 1
    }

    if ($null -eq $svc) {
        Write-Warning '[install-local-lms] No LMS Windows service (e.g. squeezesvc) was found. Please restart Lyrion Music Server manually.'
        return $false
    }

    if (-not (Test-IsAdministrator)) {
        Write-Warning "[install-local-lms] Skipping restart of service '$($svc.Name)' ($($svc.DisplayName)): Administrator privileges are required."
        Write-Host "  Run from an elevated PowerShell prompt: Restart-Service -Name '$($svc.Name)'" -ForegroundColor Yellow
        return $false
    }

    if ($svc.Status -eq 'Running') {
        Write-Host "[install-local-lms] Restarting service '$($svc.Name)' ($($svc.DisplayName))..." -ForegroundColor Cyan
        Restart-Service -Name $svc.Name -Force
        $svc.Refresh()
        Write-Host "[install-local-lms] Service '$($svc.Name)' is now $($svc.Status)." -ForegroundColor Green
        return $true
    }
    else {
        Write-Host "[install-local-lms] Service '$($svc.Name)' ($($svc.DisplayName)) is currently $($svc.Status) (LMS may be running via tray app or stopped)." -ForegroundColor Yellow
        Write-Host "  Start the service with: Start-Service -Name '$($svc.Name)' (or restart LMS from the system tray)." -ForegroundColor Yellow
        return $false
    }
}

# 1. Build & package unless -SkipBuild was requested
if (-not $SkipBuild) {
    Invoke-NpmStep -ScriptName 'build' -WorkingDir $ProjectRoot
    Invoke-NpmStep -ScriptName 'package:plugin' -WorkingDir $ProjectRoot
}
else {
    Write-Host '[install-local-lms] Skipping build and packaging (-SkipBuild).' -ForegroundColor Yellow
}

# 2. Validate staged plugin output
$stagedDir = Join-Path $ProjectRoot (Join-Path 'dist-plugin' $PluginName)
if (-not (Test-Path -LiteralPath $stagedDir -PathType Container)) {
    throw "Staged plugin directory not found at '$stagedDir'. Run without -SkipBuild or run 'npm run build' and 'npm run package:plugin' first."
}

$requiredStagedFiles = @(
    'install.xml',
    'Plugin.pm',
    'strings.txt',
    'custom-types.conf',
    'HTML\muthur\index.html',
    'HTML\muthur\skinconfig.yml'
)
foreach ($relFile in $requiredStagedFiles) {
    $checkPath = Join-Path $stagedDir $relFile
    if (-not (Test-Path -LiteralPath $checkPath -PathType Leaf)) {
        throw "Staged plugin is incomplete: missing '$checkPath'. Re-run 'npm run package:plugin'."
    }
}

# 3. Resolve destination LMS Plugins directory
$targetPluginsDir = Resolve-LmsPluginsDir -ExplicitDir $PluginsDir
$destPluginDir = Join-Path $targetPluginsDir $PluginName

# 4. Clean install into <PluginsDir>\MuthurSkin
Write-Host "[install-local-lms] Installing $PluginName -> $destPluginDir" -ForegroundColor Cyan
if (Test-Path -LiteralPath $destPluginDir) {
    Remove-Item -LiteralPath $destPluginDir -Recurse -Force
}

Copy-Item -LiteralPath $stagedDir -Destination $destPluginDir -Recurse -Force

# Sanity check installed destination
foreach ($relFile in @('install.xml', 'Plugin.pm', 'HTML\muthur\index.html')) {
    $installedFile = Join-Path $destPluginDir $relFile
    if (-not (Test-Path -LiteralPath $installedFile -PathType Leaf)) {
        throw "Installation verification failed: missing '$installedFile'."
    }
}

# 5. Optional Windows service restart
$restarted = $false
if ($RestartService) {
    $restarted = Restart-LmsWindowsService
}

# 6. Summary & launch instructions
Write-Host ''
Write-Host '============================================================' -ForegroundColor Green
Write-Host '  MU-TH-UR 6000 Skin Installed Successfully' -ForegroundColor Green
Write-Host '============================================================' -ForegroundColor Green
Write-Host "  Installed To : $destPluginDir"
Write-Host '  Skin URL     : http://localhost:9000/muthur/'
Write-Host '  LAN URL      : http://<lms-host>:9000/muthur/'
if (-not $restarted) {
    Write-Host ''
    Write-Host '  Next step: Restart Lyrion Music Server so it loads MuthurSkin,' -ForegroundColor Yellow
    Write-Host '  then open http://localhost:9000/muthur/ in your browser.' -ForegroundColor Yellow
    Write-Host '  (Or select "MU-TH-UR 6000" in Settings > Interface > Web Interface.)' -ForegroundColor Yellow
}
else {
    Write-Host ''
    Write-Host '  LMS restarted. Open http://localhost:9000/muthur/ in your browser.' -ForegroundColor Green
}
Write-Host '============================================================' -ForegroundColor Green
