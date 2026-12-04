#Requires -Version 5.1

param(
    [switch]$SkipLmStudio,
    [switch]$SkipInstall,
    [switch]$ForceInstall,
    [string]$Model = $(
        if ($env:LM_STUDIO_MODEL)
        {
            $env:LM_STUDIO_MODEL
        }
        else
        {
            "gemma4-26b-a4b-uncensored-hauhaucs-balanced"
        }
    ),
    [int]$LmStudioPort = 1234,
    [int]$ContextLength = 2048
)

$ErrorActionPreference = "Stop"
Set-Location -Path $PSScriptRoot

$serverProcess = $null
$webProcess = $null
$npmCommand = if ($IsWindows -or $env:OS -like "*Windows*") { "npm.cmd" } else { "npm" }

function Write-Step
{
    param([string]$Message)

    Write-Host ""
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Test-Command
{
    param([string]$Name)

    return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

function Get-LanIPv4
{
    $addressArray = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object {
            $_.IPAddress -notlike "127.*" `
                -and $_.PrefixOrigin -ne "WellKnown" `
                -and $_.AddressState -eq "Preferred"
        } |
        Sort-Object -Property InterfaceMetric |
        Select-Object -ExpandProperty IPAddress

    if ($addressArray -and $addressArray.Count -gt 0)
    {
        return $addressArray[0]
    }

    return $null
}

function Test-LmStudioOnline
{
    param([int]$Port)

    try
    {
        $response = Invoke-WebRequest `
            -Uri "http://127.0.0.1:$Port/v1/models" `
            -UseBasicParsing `
            -TimeoutSec 2

        return $response.StatusCode -eq 200
    }
    catch
    {
        return $false
    }
}

function Install-PackageIfNeeded
{
    param(
        [string]$PackagePath,
        [switch]$SkipInstall,
        [switch]$ForceInstall
    )

    $nodeModulesPath = Join-Path $PackagePath "node_modules"
    $needsInstall = $ForceInstall -or -not (Test-Path $nodeModulesPath)

    if (-not $needsInstall)
    {
        return
    }

    if ($SkipInstall)
    {
        throw "Dependencias ausentes em $PackagePath. Rode sem -SkipInstall."
    }

    $packageName = Split-Path $PackagePath -Leaf
    Write-Step "Instalando dependencias em $packageName"
    Push-Location $PackagePath
    try
    {
        & $npmCommand install
        if ($LASTEXITCODE -ne 0)
        {
            throw "npm install falhou em $PackagePath"
        }
    }
    finally
    {
        Pop-Location
    }
}

function Ensure-Dependencies
{
    param(
        [switch]$SkipInstall,
        [switch]$ForceInstall
    )

    if (-not (Test-Command "node"))
    {
        throw "Node.js nao encontrado. Instale Node.js 20+ e tente de novo."
    }

    if (-not (Test-Command $npmCommand) -and -not (Test-Command "npm"))
    {
        throw "npm nao encontrado. Instale Node.js 20+ e tente de novo."
    }

    Install-PackageIfNeeded `
        -PackagePath (Join-Path $PSScriptRoot "server") `
        -SkipInstall:$SkipInstall `
        -ForceInstall:$ForceInstall

    Install-PackageIfNeeded `
        -PackagePath (Join-Path $PSScriptRoot "web") `
        -SkipInstall:$SkipInstall `
        -ForceInstall:$ForceInstall
}

function Start-LmStudioStack
{
    param(
        [string]$Model,
        [int]$Port,
        [int]$ContextLength
    )

    if (-not (Test-Command "lms"))
    {
        Write-Host "Aviso: CLI 'lms' nao encontrada. Pulando LM Studio." -ForegroundColor Yellow
        Write-Host "Abra o LM Studio manualmente e inicie o servidor local." -ForegroundColor Yellow
        return
    }

    if (Test-LmStudioOnline -Port $Port)
    {
        Write-Step "LM Studio ja esta online em :$Port"
        return
    }

    Write-Step "Carregando modelo no LM Studio: $Model"
    & lms load $Model --gpu max -c $ContextLength -y
    if ($LASTEXITCODE -ne 0)
    {
        throw "Falha ao carregar o modelo no LM Studio."
    }

    Write-Step "Iniciando servidor LM Studio na porta $Port"
    & lms server start --port $Port
    if ($LASTEXITCODE -ne 0)
    {
        throw "Falha ao iniciar o servidor do LM Studio."
    }

    $deadline = (Get-Date).AddSeconds(60)
    while ((Get-Date) -lt $deadline)
    {
        if (Test-LmStudioOnline -Port $Port)
        {
            Write-Host "LM Studio pronto." -ForegroundColor Green
            return
        }

        Start-Sleep -Seconds 2
    }

    Write-Host "Aviso: LM Studio nao respondeu a tempo. Seguindo mesmo assim." -ForegroundColor Yellow
}

function Stop-ChildProcess
{
    param([System.Diagnostics.Process]$Process)

    if ($null -eq $Process)
    {
        return
    }

    if ($Process.HasExited)
    {
        return
    }

    try
    {
        & taskkill.exe /PID $Process.Id /T /F 2>$null | Out-Null
    }
    catch
    {
        try
        {
            Stop-Process -Id $Process.Id -Force -ErrorAction SilentlyContinue
        }
        catch
        {
        }
    }
}

function Stop-All
{
    Write-Host ""
    Write-Step "Encerrando processos..."
    Stop-ChildProcess -Process $script:serverProcess
    Stop-ChildProcess -Process $script:webProcess
}

# -- STATEMENTS

try
{
    Write-Host "Home LLM Chat" -ForegroundColor Green
    Write-Host "Raiz: $PSScriptRoot"

    Ensure-Dependencies -SkipInstall:$SkipInstall -ForceInstall:$ForceInstall

    if (-not $SkipLmStudio)
    {
        Start-LmStudioStack -Model $Model -Port $LmStudioPort -ContextLength $ContextLength
    }
    else
    {
        Write-Step "Pulando LM Studio (-SkipLmStudio)"
    }

    Write-Step "Iniciando API (server)"
    $serverProcess = Start-Process `
        -FilePath $npmCommand `
        -ArgumentList @("run", "dev") `
        -WorkingDirectory (Join-Path $PSScriptRoot "server") `
        -NoNewWindow `
        -PassThru

    Write-Step "Iniciando interface (web)"
    $webProcess = Start-Process `
        -FilePath $npmCommand `
        -ArgumentList @("run", "dev") `
        -WorkingDirectory (Join-Path $PSScriptRoot "web") `
        -NoNewWindow `
        -PassThru

    $lanIp = Get-LanIPv4

    Write-Host ""
    Write-Host "Pronto." -ForegroundColor Green
    Write-Host "PC:      http://localhost:5173"
    if ($lanIp)
    {
        Write-Host "Celular: http://${lanIp}:5173"
    }
    else
    {
        Write-Host "Celular: http://SEU_IP:5173  (use ipconfig para descobrir)"
    }
    Write-Host ""
    Write-Host "Ctrl+C para parar tudo." -ForegroundColor DarkGray

    while ($true)
    {
        if ($serverProcess.HasExited -or $webProcess.HasExited)
        {
            Write-Host "Um dos processos encerrou. Finalizando..." -ForegroundColor Yellow
            break
        }

        Start-Sleep -Seconds 1
    }
}
finally
{
    Stop-All
}
