# ============================================================
#  Comedor & Bar — Script de instalación y arranque
#  Ejecutar con: powershell -ExecutionPolicy Bypass -File instalar.ps1
#  Recomendado: ejecutar como Administrador para configurar el firewall
# ============================================================

$ErrorActionPreference = "Stop"
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $dir

function Write-Step { param($msg) Write-Host "`n>>> $msg" -ForegroundColor Cyan }
function Write-OK   { param($msg) Write-Host "    OK: $msg" -ForegroundColor Green }
function Write-Warn { param($msg) Write-Host "    AVISO: $msg" -ForegroundColor Yellow }
function Write-Fail { param($msg) Write-Host "    ERROR: $msg" -ForegroundColor Red; exit 1 }

# ── Verificar si corre como Administrador ───────────────────
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]"Administrator")
if (-Not $isAdmin) {
    Write-Host ""
    Write-Host "  AVISO: Este script no esta corriendo como Administrador." -ForegroundColor Yellow
    Write-Host "  La regla de firewall (acceso desde celulares) no se podra crear." -ForegroundColor Yellow
    Write-Host "  Para habilitarla, vuelve a ejecutar el script haciendo clic derecho" -ForegroundColor Yellow
    Write-Host "  en instalar.ps1 > 'Ejecutar con PowerShell' como Administrador." -ForegroundColor Yellow
    Write-Host ""
    Start-Sleep -Seconds 2
}

Write-Host ""
Write-Host "============================================" -ForegroundColor Yellow
Write-Host "   Comedor & Bar - Instalador" -ForegroundColor Yellow
Write-Host "============================================" -ForegroundColor Yellow

# ── 1. Verificar / instalar Python ──────────────────────────
Write-Step "Verificando Python..."
$pyOk = $false
try {
    $pyver = python --version 2>&1
    if ($pyver -match "Python") { $pyOk = $true; Write-OK $pyver }
} catch {}

if (-Not $pyOk) {
    Write-Host "    Python no encontrado. Descargando instalador..." -ForegroundColor Yellow
    $pyInstaller = "$env:TEMP\python_installer.exe"
    $pyUrl = "https://www.python.org/ftp/python/3.13.3/python-3.13.3-amd64.exe"
    try {
        Invoke-WebRequest -Uri $pyUrl -OutFile $pyInstaller -UseBasicParsing
        Write-Host "    Instalando Python (puede tardar unos minutos)..." -ForegroundColor Yellow
        Start-Process -FilePath $pyInstaller -ArgumentList "/quiet InstallAllUsers=0 PrependPath=1 Include_pip=1" -Wait
        Remove-Item $pyInstaller -ErrorAction SilentlyContinue
        # Recargar PATH para que python quede disponible
        $env:Path = [System.Environment]::GetEnvironmentVariable("Path","User") + ";" + [System.Environment]::GetEnvironmentVariable("Path","Machine")
        $pyver = python --version 2>&1
        Write-OK "Python instalado: $pyver"
    } catch {
        Write-Fail "No se pudo instalar Python automaticamente. Instalalo manualmente desde https://www.python.org/downloads/"
    }
}

# ── 2. Crear entorno virtual ─────────────────────────────────
Write-Step "Creando entorno virtual (.venv)..."
if (-Not (Test-Path ".venv")) {
    python -m venv .venv
    Write-OK "Entorno virtual creado"
} else {
    Write-OK "Entorno virtual ya existe"
}

# ── 3. Instalar dependencias ─────────────────────────────────
Write-Step "Instalando dependencias Python..."
& ".venv\Scripts\python.exe" -m pip install --upgrade pip --quiet
& ".venv\Scripts\pip.exe" install -r requirements.txt --quiet
if ($LASTEXITCODE -ne 0) { Write-Fail "Error instalando dependencias" }

# Verificar paquetes críticos uno por uno
Write-Host "    Verificando paquetes criticos..."
$paquetes = @("flask", "flask_cors", "PIL", "openpyxl", "win32print")
$faltantes = @()
foreach ($pkg in $paquetes) {
    $check = & ".venv\Scripts\python.exe" -c "import $pkg" 2>&1
    if ($LASTEXITCODE -ne 0) { $faltantes += $pkg }
}
if ($faltantes.Count -gt 0) {
    Write-Warn "Algunos paquetes no pudieron importarse: $($faltantes -join ', ')"
    Write-Warn "Intentando reinstalar..."
    & ".venv\Scripts\pip.exe" install flask flask-cors Pillow openpyxl "pywin32; sys_platform == 'win32'" --quiet
}
Write-OK "Dependencias instaladas"

# ── 4. Regla de Firewall ─────────────────────────────────────
Write-Step "Configurando firewall (puerto 3000)..."
$ruleName = "ComerdorBar Puerto 3000"
$ruleExists = netsh advfirewall firewall show rule name=$ruleName 2>$null
if ($LASTEXITCODE -ne 0) {
    if ($isAdmin) {
        netsh advfirewall firewall add rule name=$ruleName protocol=TCP dir=in localport=3000 action=allow | Out-Null
        if ($LASTEXITCODE -eq 0) {
            Write-OK "Regla de firewall creada — puerto 3000 habilitado para acceso desde celulares"
        } else {
            Write-Warn "No se pudo crear la regla de firewall"
        }
    } else {
        Write-Warn "Omitido (se requieren permisos de Administrador)"
        Write-Warn "Ejecuta instalar.ps1 como Administrador para habilitar acceso desde celulares"
    }
} else {
    Write-OK "Regla de firewall ya existe"
}

# ── 5. Crear carpetas necesarias ─────────────────────────────
Write-Step "Creando carpetas necesarias..."
$carpetas = @("backups", "uploads", "uploads\img", "uploads\img\productos", "uploads\img\logos")
foreach ($c in $carpetas) {
    if (-Not (Test-Path $c)) {
        New-Item -ItemType Directory -Path $c | Out-Null
        Write-OK "Carpeta creada: $c"
    }
}

# ── 6. Inicializar base de datos ─────────────────────────────
Write-Step "Inicializando base de datos..."
& ".venv\Scripts\python.exe" -c "import app; print('Base de datos OK')"
if ($LASTEXITCODE -ne 0) { Write-Fail "Error inicializando la base de datos" }

# ── 7. Crear lanzadores ──────────────────────────────────────
Write-Step "Creando archivos de inicio..."

# VBS oculto — inicia el servidor sin ventana visible
$vbs = @"
Dim dir, shell
dir  = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = dir
shell.Run dir & "\.venv\Scripts\python.exe app.py", 0, False
WScript.Sleep 2500
shell.Run "http://localhost:3000"
"@
[System.IO.File]::WriteAllText("$dir\iniciar_oculto.vbs", $vbs, [System.Text.UTF8Encoding]::new($false))
Write-OK "Archivo 'iniciar_oculto.vbs' creado (inicio sin ventana)"

# BAT visible — para diagnóstico o si algo falla
$bat = @"
@echo off
cd /d "%~dp0"
echo Iniciando Comedor ^& Bar (modo visible)...
echo Para cerrar el servidor usa el boton Apagar en la app.
echo.
start "" "http://localhost:3000"
timeout /t 2 /nobreak >nul
.venv\Scripts\python.exe app.py
pause
"@
Set-Content -Path "Iniciar servidor.bat" -Value $bat -Encoding UTF8
Write-OK "Archivo 'Iniciar servidor.bat' creado (modo visible/diagnóstico)"

# Acceso directo en el escritorio apuntando al VBS
Write-Step "Creando acceso directo en el escritorio..."
try {
    $wsh      = New-Object -ComObject WScript.Shell
    $desktop  = $wsh.SpecialFolders("Desktop")
    $lnk      = $wsh.CreateShortcut("$desktop\Comedor & Bar.lnk")
    $lnk.TargetPath       = "wscript.exe"
    $lnk.Arguments        = "`"$dir\iniciar_oculto.vbs`""
    $lnk.WorkingDirectory = $dir
    $lnk.Description      = "Iniciar Comedor & Bar"
    $lnk.Save()
    Write-OK "Acceso directo creado en el escritorio"
} catch {
    Write-Host "    No se pudo crear el acceso directo: $_" -ForegroundColor Yellow
}

# ── 8. Listo ─────────────────────────────────────────────────
Write-Host ""
Write-Host "============================================" -ForegroundColor Green
Write-Host "   Instalacion completada!" -ForegroundColor Green
Write-Host "============================================" -ForegroundColor Green
Write-Host ""
Write-Host "Para iniciar el sistema:" -ForegroundColor White
Write-Host "   - Doble clic en el acceso directo del escritorio (sin ventana)" -ForegroundColor Yellow
Write-Host "   - O ejecuta 'reiniciar.bat' para inicio limpio con diagnostico" -ForegroundColor Yellow
Write-Host "   - Para diagnostico detallado usa 'Iniciar servidor.bat' (con ventana)" -ForegroundColor Gray
Write-Host ""

# Mostrar IP de red
$ip = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -like "192.*" -or $_.IPAddress -like "10.*" -or $_.IPAddress -like "172.*" } | Select-Object -First 1).IPAddress
if ($ip) {
    Write-Host "Acceso en red local:" -ForegroundColor White
    Write-Host "   Esta PC:   http://localhost:3000" -ForegroundColor Cyan
    Write-Host "   Celulares: http://${ip}:3000" -ForegroundColor Cyan
    Write-Host "   Carta QR:  http://${ip}:3000/carta" -ForegroundColor Cyan
    Write-Host ""
}

Write-Host "Para apagar: usa el boton de encendido en la barra lateral." -ForegroundColor White
Write-Host ""

# Preguntar si arrancar ahora
$resp = Read-Host "Iniciar el servidor ahora? (S/N)"
if ($resp -match "^[Ss]") {
    Write-Host ""
    Write-Host "Iniciando servidor oculto en http://localhost:3000 ..." -ForegroundColor Cyan
    Start-Process "wscript.exe" -ArgumentList "`"$dir\iniciar_oculto.vbs`""
}
