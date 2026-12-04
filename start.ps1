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

function Invoke-Lms
{
    param(
        [Parameter(Mandatory = $true)]
        [string[]]$ArgumentArray
    )

    $previousErrorAction = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try
    {
        & lms @ArgumentArray 2>&1 | ForEach-Object {
            if ($_ -is [System.Management.Automation.ErrorRecord])
            {
                Write-Host $_.ToString()
            }
            else
            {
                Write-Host $_
            }
        }

        return $LASTEXITCODE
    }
    finally
    {
        $ErrorActionPreference = $previousErrorAction
    }
}

function Test-LmsCliConnected
{
    $previousErrorAction = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try
    {
        $output = & lms ps 2>&1 | Out-String
        if ($output -match "No running LM Studio|no valid installation|Failed to start or connect")
        {
            return $false
        }

        return $LASTEXITCODE -eq 0
    }
    catch
    {
        return $false
    }
    finally
    {
        $ErrorActionPreference = $previousErrorAction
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

function Get-LmStudioAppLaunchInfo
{
    $installLocationPath = Join-Path $env:USERPROFILE ".lmstudio\apps\bionic\.internal\app-install-location.json"
    if (Test-Path $installLocationPath)
    {
        try
        {
            $installInfo = Get-Content -Path $installLocationPath -Raw | ConvertFrom-Json
            if ($installInfo.path -and (Test-Path $installInfo.path))
            {
                $argumentArray = @()
                if ($installInfo.argv -and $installInfo.argv.Count -gt 1)
                {
                    $argumentArray = @($installInfo.argv | Select-Object -Skip 1)
                }

                $workingDirectory = $installInfo.cwd
                if (-not $workingDirectory)
                {
                    $workingDirectory = Split-Path $installInfo.path -Parent
                }

                return [pscustomobject]@{
                    Path = $installInfo.path
                    ArgumentArray = $argumentArray
                    WorkingDirectory = $workingDirectory
                }
            }
        }
        catch
        {
        }
    }

    $candidatePathArray = @(
        "D:\Personal\Programas\LM Studio\Bionic\Bionic.exe",
        (Join-Path $env:LOCALAPPDATA "Programs\LM Studio\LM Studio.exe"),
        (Join-Path $env:LOCALAPPDATA "LM Studio\LM Studio.exe"),
        (Join-Path ${env:ProgramFiles} "LM Studio\LM Studio.exe")
    )

    foreach ($candidatePath in $candidatePathArray)
    {
        if ($candidatePath -and (Test-Path $candidatePath))
        {
            return [pscustomobject]@{
                Path = $candidatePath
                ArgumentArray = @("--run-as-service")
                WorkingDirectory = (Split-Path $candidatePath -Parent)
            }
        }
    }

    return $null
}

function Test-LmStudioAppRunning
{
    $processArray = Get-Process -Name "Bionic","LM Studio" -ErrorAction SilentlyContinue
    return [bool]$processArray
}

function Stop-LmStudioApp
{
    Write-Step "Reiniciando LM Studio/Bionic travado"
    $killExitCode = 0

    try
    {
        $process = Start-Process `
            -FilePath "taskkill.exe" `
            -ArgumentList @("/F", "/IM", "Bionic.exe") `
            -Verb RunAs `
            -PassThru `
            -Wait
        $killExitCode = $process.ExitCode
    }
    catch
    {
        & taskkill.exe /F /IM "Bionic.exe" 2>$null | Out-Null
        & taskkill.exe /F /IM "LM Studio.exe" 2>$null | Out-Null
    }

    Start-Sleep -Seconds 2

    if (Test-LmStudioAppRunning)
    {
        Write-Host "Nao foi possivel encerrar o Bionic automaticamente." -ForegroundColor Yellow
        Write-Host "Feche pelo tray/Gerenciador de Tarefas e rode npm start de novo." -ForegroundColor Yellow
        return $false
    }

    return $true
}

function Start-LmStudioApp
{
    $launchInfo = Get-LmStudioAppLaunchInfo
    if (-not $launchInfo)
    {
        throw "Executavel do LM Studio/Bionic nao encontrado."
    }

    Write-Step "Abrindo LM Studio/Bionic"
    $startParams = @{
        FilePath = $launchInfo.Path
        WorkingDirectory = $launchInfo.WorkingDirectory
    }
    if ($launchInfo.ArgumentArray -and $launchInfo.ArgumentArray.Count -gt 0)
    {
        $startParams.ArgumentList = $launchInfo.ArgumentArray
    }
    Start-Process @startParams | Out-Null
}

function Wait-LmsCliConnected
{
    param([int]$TimeoutSeconds = 60)

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline)
    {
        if (Test-LmsCliConnected)
        {
            return $true
        }

        Start-Sleep -Seconds 2
    }

    return $false
}

function Ensure-LmsCliReady
{
    if (Test-LmsCliConnected)
    {
        return
    }

    if (Test-LmStudioAppRunning)
    {
        $stopped = Stop-LmStudioApp
        if (-not $stopped)
        {
            throw "Bionic esta rodando, mas a CLI lms nao consegue conectar."
        }
    }

    Start-LmStudioApp

    if (-not (Wait-LmsCliConnected -TimeoutSeconds 60))
    {
        throw "LM Studio/Bionic abriu, mas a CLI lms nao conectou a tempo."
    }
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
        throw "CLI 'lms' nao encontrada no PATH. Abra o Bionic/LM Studio uma vez e tente de novo."
    }

    if (Test-LmStudioOnline -Port $Port)
    {
        Write-Step "LM Studio ja esta online em :$Port"
        return
    }

    Ensure-LmsCliReady

    Write-Step "Iniciando servidor LM Studio na porta $Port"
    $serverExitCode = Invoke-Lms -ArgumentArray @(
        "server", "start",
        "--port", "$Port",
        "--cors",
        "--bind", "0.0.0.0"
    )
    if ($serverExitCode -ne 0 -and -not (Test-LmStudioOnline -Port $Port))
    {
        throw "Falha ao iniciar o servidor local do LM Studio na porta $Port."
    }

    Write-Step "Carregando modelo: $Model"
    $loadExitCode = Invoke-Lms -ArgumentArray @(
        "load", $Model,
        "--gpu", "max",
        "-c", "$ContextLength",
        "-y"
    )
    if ($loadExitCode -ne 0)
    {
        throw "Falha ao carregar o modelo '$Model'."
    }

    $deadline = (Get-Date).AddSeconds(90)
    while ((Get-Date) -lt $deadline)
    {
        if (Test-LmStudioOnline -Port $Port)
        {
            Write-Host "LM Studio pronto." -ForegroundColor Green
            return
        }

        Start-Sleep -Seconds 2
    }

    throw "LM Studio nao respondeu em http://127.0.0.1:$Port/v1/models"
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
    Write-Step "Encerrando processos do chat..."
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
    Write-Host "Ctrl+C para parar o chat (API + web)." -ForegroundColor DarkGray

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
