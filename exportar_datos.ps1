# ============================================================
#  Comedor & Bar - Exportar datos para migracion
#  Genera un ZIP con la base de datos + imagenes
#  Ejecutar con: powershell -ExecutionPolicy Bypass -File exportar_datos.ps1
# ============================================================

$ErrorActionPreference = "Stop"
$dir   = Split-Path -Parent $MyInvocation.MyCommand.Path
$fecha = Get-Date -Format "yyyy-MM-dd_HH-mm"
$zip   = "$dir\migracion_$fecha.zip"

Write-Host ""
Write-Host "============================================" -ForegroundColor Yellow
Write-Host "   Comedor & Bar - Exportar Datos" -ForegroundColor Yellow
Write-Host "============================================" -ForegroundColor Yellow
Write-Host ""

# ── 1. Verificar que el servidor este detenido ───────────────
Write-Host ">>> Verificando servidor..." -ForegroundColor Cyan
$puerto = netstat -ano 2>$null | Select-String ":3000.*LISTEN"
if ($puerto) {
    Write-Host ""
    Write-Host "  ADVERTENCIA: El servidor esta corriendo en el puerto 3000." -ForegroundColor Yellow
    Write-Host "  Para un backup 100% seguro, detene el servidor primero" -ForegroundColor Yellow
    Write-Host "  (boton Apagar en la app, o cerra la ventana del servidor)." -ForegroundColor Yellow
    Write-Host ""
    $resp = Read-Host "  Continuar de todas formas? El backup puede quedar incompleto (S/N)"
    if ($resp -notmatch "^[Ss]") {
        Write-Host "  Operacion cancelada." -ForegroundColor Gray
        exit 0
    }
} else {
    Write-Host "    OK: Servidor detenido"
}

# ── 2. Verificar archivo fuente ──────────────────────────────
Write-Host ">>> Verificando archivos..." -ForegroundColor Cyan
$dbPath = "$dir\db\comedorbar.db"
if (-Not (Test-Path $dbPath)) {
    Write-Host "  ERROR: No se encontro la base de datos en $dbPath" -ForegroundColor Red
    pause; exit 1
}
$dbSizeKB = [math]::Round((Get-Item $dbPath).Length / 1KB)
Write-Host "    OK: Base de datos encontrada ($dbSizeKB KB)"

# ── 3. Preparar carpeta temporal ─────────────────────────────
Write-Host ">>> Preparando datos..." -ForegroundColor Cyan
$tmpDir = "$env:TEMP\comedorbar_export_$fecha"
New-Item -ItemType Directory -Path $tmpDir               | Out-Null
New-Item -ItemType Directory -Path "$tmpDir\db"          | Out-Null
New-Item -ItemType Directory -Path "$tmpDir\img\logos"      | Out-Null
New-Item -ItemType Directory -Path "$tmpDir\img\productos"  | Out-Null

# Copiar base de datos
Copy-Item $dbPath "$tmpDir\db\comedorbar.db"
Write-Host "    OK: Base de datos copiada"

# Copiar logos
$logoSrc = "$dir\public\img\logos"
if (Test-Path $logoSrc) {
    Get-ChildItem $logoSrc -File | ForEach-Object { Copy-Item $_.FullName "$tmpDir\img\logos\" }
    $nLogos = (Get-ChildItem "$tmpDir\img\logos" -File).Count
    Write-Host "    OK: $nLogos logo(s) copiado(s)"
}

# Copiar imagenes de productos
$prodSrc = "$dir\public\img\productos"
if (Test-Path $prodSrc) {
    Get-ChildItem $prodSrc -File | ForEach-Object { Copy-Item $_.FullName "$tmpDir\img\productos\" }
    $nProds = (Get-ChildItem "$tmpDir\img\productos" -File).Count
    Write-Host "    OK: $nProds imagen(es) de productos copiada(s)"
}

# ── 4. Comprimir en ZIP ──────────────────────────────────────
Write-Host ">>> Comprimiendo en ZIP..." -ForegroundColor Cyan
Compress-Archive -Path "$tmpDir\*" -DestinationPath $zip -Force
Remove-Item $tmpDir -Recurse -Force -ErrorAction SilentlyContinue

$zipKB = [math]::Round((Get-Item $zip).Length / 1KB)
Write-Host "    OK: ZIP creado ($zipKB KB)"

# ── 5. Resumen ───────────────────────────────────────────────
Write-Host ""
Write-Host "============================================" -ForegroundColor Green
Write-Host "   Exportacion completada!" -ForegroundColor Green
Write-Host "============================================" -ForegroundColor Green
Write-Host ""
Write-Host "  Archivo:" -ForegroundColor White
Write-Host "  $zip" -ForegroundColor Cyan
Write-Host ""
Write-Host "  Contiene:" -ForegroundColor White
Write-Host "   db\comedorbar.db      Todos los datos del sistema" -ForegroundColor Gray
Write-Host "   img\logos\            Logo del sistema y ticket" -ForegroundColor Gray
Write-Host "   img\productos\        Fotos de los productos" -ForegroundColor Gray
Write-Host ""
Write-Host "  Como migrar a una nueva PC o version:" -ForegroundColor White
Write-Host "   1. En la nueva PC: ejecutar instalar.ps1" -ForegroundColor Yellow
Write-Host "   2. Detener el servidor si esta corriendo" -ForegroundColor Yellow
Write-Host "   3. Copiar este ZIP a la nueva carpeta del sistema" -ForegroundColor Yellow
Write-Host "   4. Ejecutar importar_datos.ps1 en la nueva carpeta" -ForegroundColor Yellow
Write-Host "   5. Iniciar el servidor: los datos aparecen solos" -ForegroundColor Yellow
Write-Host ""
pause

$explorerArg = "/select," + $zip
Start-Process "explorer.exe" -ArgumentList $explorerArg
