Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Write-Step {
    param([string]$Message)
    Write-Host ""
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Assert-Command {
    param([string]$CommandName)
    if (-not (Get-Command $CommandName -ErrorAction SilentlyContinue)) {
        throw "Required command '$CommandName' was not found in PATH."
    }
}

function Invoke-Checked {
    param([scriptblock]$Command)
    & $Command
    if ($LASTEXITCODE -ne 0) {
        throw "Command failed with exit code $LASTEXITCODE"
    }
}

function Invoke-NpmInstall {
    param([string]$ProjectDir)
    Write-Step "Installing Node dependencies in $ProjectDir"
    Push-Location $ProjectDir
    try {
        Invoke-Checked { npm install }
    }
    finally {
        Pop-Location
    }
}

function Ensure-PythonVenv {
    param(
        [string]$BackendDir,
        [string]$RequirementsFile
    )

    $venvDir = Join-Path $BackendDir ".venv"
    $venvPython = Join-Path $venvDir "Scripts/python.exe"

    Write-Step "Preparing Python environment in $BackendDir"

    if (-not (Test-Path $venvPython)) {
        Write-Host "Creating virtual environment with uv..."
        Invoke-Checked { uv venv $venvDir }
    }

    $requirementsForInstall = $RequirementsFile
    $tempRequirementsPath = $null
    $requirementsBytes = [System.IO.File]::ReadAllBytes($RequirementsFile)
    $sampleCount = [Math]::Min($requirementsBytes.Length, 64)
    $hasNullBytes = $false
    for ($i = 0; $i -lt $sampleCount; $i++) {
        if ($requirementsBytes[$i] -eq 0) {
            $hasNullBytes = $true
            break
        }
    }

    if ($hasNullBytes) {
        Write-Host "Normalizing requirements encoding to UTF-8 for uv..."
        $requirementsText = [System.Text.Encoding]::Unicode.GetString($requirementsBytes)
        $requirementsText = $requirementsText.Replace("`0", "")
        $requirementsText = $requirementsText.TrimStart([char]0xFEFF)
        $tempRequirementsPath = Join-Path $env:TEMP ("requirements-normalized-{0}.txt" -f ([Guid]::NewGuid().ToString("N")))
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::WriteAllText($tempRequirementsPath, $requirementsText, $utf8NoBom)
        $requirementsForInstall = $tempRequirementsPath
    }

    Write-Host "Installing Python dependencies from $RequirementsFile using uv..."
    try {
        Invoke-Checked { uv pip install --python $venvPython -r $requirementsForInstall }
    }
    finally {
        if ($tempRequirementsPath -and (Test-Path $tempRequirementsPath)) {
            Remove-Item $tempRequirementsPath -Force
        }
    }
}

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

Assert-Command "node"
Assert-Command "npm"
Assert-Command "python"
Assert-Command "uv"

Write-Step "Using repository root $repoRoot"

$nodeProjects = @(
    $repoRoot,
    (Join-Path $repoRoot "aimockinterview"),
    (Join-Path $repoRoot "aimockinterview/backend"),
    (Join-Path $repoRoot "aimockinterview/frontend"),
    (Join-Path $repoRoot "module1"),
    (Join-Path $repoRoot "module1/node-backend"),
    (Join-Path $repoRoot "module1/Frontend"),
    (Join-Path $repoRoot "meeting-janus"),
    (Join-Path $repoRoot "meeting-janus/backend"),
    (Join-Path $repoRoot "meeting-janus/frontend")
)

foreach ($project in $nodeProjects) {
    if (-not (Test-Path (Join-Path $project "package.json"))) {
        throw "package.json not found in expected project directory: $project"
    }
    Invoke-NpmInstall -ProjectDir $project
}

$pythonBackends = @(
    @{
        Dir = (Join-Path $repoRoot "module1/py-backend")
        Requirements = "requirements.txt"
    },
    @{
        Dir = (Join-Path $repoRoot "meeting-janus/pybackend")
        Requirements = "requirements.txt"
    }
)

foreach ($backend in $pythonBackends) {
    $backendDir = $backend.Dir
    $requirementsPath = Join-Path $backendDir $backend.Requirements
    if (-not (Test-Path $requirementsPath)) {
        throw "requirements.txt not found in expected backend directory: $backendDir"
    }
    Ensure-PythonVenv -BackendDir $backendDir -RequirementsFile $requirementsPath
}

Write-Step "Setup completed successfully"
Write-Host "Run 'npm run dev:all' from repo root to start all apps."
