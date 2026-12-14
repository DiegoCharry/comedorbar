# ============================================================
#  Comedor & Bar — Importar datos desde backup de migración
#  Ejecutar en la NUEVA instalacion, después de instalar.ps1
#  Ejecutar con: powershell -ExecutionPolicy Bypass -File importar_datos.ps1
# ============================================================

$ErrorActionPreference = "Stop"
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host ""
Write-Host "============================================" -ForegroundColor Yellow
Write-Host "   Comedor & Bar - Importar Datos" -ForegroundColor Yellow
Write-Host "============================================" -ForegroundColor Yellow
Write-Host ""

# ── Verificar instalación ────────────────────────────────────
if (-Not (Test-Path "$dir\.venv\Scripts\python.exe")) {
    Write-Host "  ERROR: No se encontró el entorno virtual." -ForegroundColor Red
    Write-Host "  Ejecuta primero instalar.ps1" -ForegroundColor Yellow
    pause; exit 1
}

# ── Verificar que el servidor esté detenido ──────────────────
$puerto = netstat -ano 2>$null | Select-String ":3000.*LISTEN"
if ($puerto) {
    Write-Host "  ERROR: El servidor está corriendo. Detenerlo antes de importar." -ForegroundColor Red
    Write-Host "  (botón Apagar en la app o cerrá la ventana del servidor)" -ForegroundColor Yellow
    pause; exit 1
}

# ── Seleccionar ZIP ──────────────────────────────────────────
Write-Host ">>> Seleccioná el archivo ZIP de migracion..." -ForegroundColor Cyan
Write-Host ""

# Mostrar ZIPs disponibles en la carpeta actual
$zips = Get-ChildItem $dir -Filter "migracion_*.zip" | Sort-Object LastWriteTime -Descending
if ($zips.Count -gt 0) {
    Write-Host "  ZIPs encontrados en esta carpeta:" -ForegroundColor White
    for ($i = 0; $i -lt $zips.Count; $i++) {
        $sz = [math]::Round($zips[$i].Length/1KB)
        Write-Host "  [$($i+1)] $($zips[$i].Name)  ($sz KB)" -ForegroundColor Cyan
    }
    Write-Host "  [0] Ingresar ruta manualmente" -ForegroundColor Gray
    Write-Host ""
    $sel = Read-Host "  Elegí una opción"
    if ($sel -eq "0" -or $sel -eq "") {
        $zipPath = Read-Host "  Ruta completa del ZIP"
    } elseif ([int]$sel -ge 1 -and [int]$sel -le $zips.Count) {
        $zipPath = $zips[[int]$sel - 1].FullName
    } else {
        Write-Host "  Opción inválida." -ForegroundColor Red; exit 1
    }
} else {
    Write-Host "  No se encontraron ZIPs de migración en esta carpeta." -ForegroundColor Yellow
    $zipPath = Read-Host "  Ingresá la ruta completa del ZIP de migracion"
}

if (-Not (Test-Path $zipPath)) {
    Write-Host "  ERROR: No se encontró el archivo: $zipPath" -ForegroundColor Red
    pause; exit 1
}

Write-Host ""
Write-Host "  ZIP seleccionado: $(Split-Path $zipPath -Leaf)" -ForegroundColor White
Write-Host ""

# ── Confirmar ────────────────────────────────────────────────
Write-Host "  ADVERTENCIA: Esto reemplazará la base de datos actual" -ForegroundColor Yellow
Write-Host "  y las imágenes. Los datos actuales se perderán." -ForegroundColor Yellow
Write-Host ""
$conf = Read-Host "  Confirmar importación? (S/N)"
if ($conf -notmatch "^[Ss]") {
    Write-Host "  Operación cancelada." -ForegroundColor Gray
    exit 0
}

# ── Extraer ZIP ──────────────────────────────────────────────
Write-Host ""
Write-Host ">>> Extrayendo ZIP..." -ForegroundColor Cyan
$tmpDir = "$env:TEMP\comedorbar_import_$(Get-Date -Format 'HHmmss')"
Expand-Archive -Path $zipPath -DestinationPath $tmpDir -Force
Write-Host "    OK"

# ── Restaurar DB ─────────────────────────────────────────────
Write-Host ">>> Restaurando base de datos..." -ForegroundColor Cyan
$srcDb  = "$tmpDir\db\comedorbar.db"
$dstDb  = "$dir\db\comedorbar.db"

if (-Not (Test-Path $srcDb)) {
    Write-Host "  ERROR: El ZIP no contiene db\comedorbar.db" -ForegroundColor Red
    Remove-Item $tmpDir -Recurse -Force; pause; exit 1
}

# Backup de la DB actual antes de pisarla
$bkDb = "$dir\db\comedorbar_antes_importacion.db"
if (Test-Path $dstDb) { Copy-Item $dstDb $bkDb -Force }

Copy-Item $srcDb $dstDb -Force
$sz = [math]::Round((Get-Item $dstDb).Length/1KB)
Write-Host "    OK: Base de datos restaurada ($sz KB)"

# ── Restaurar logos ──────────────────────────────────────────
Write-Host ">>> Restaurando logos..." -ForegroundColor Cyan
$srcLogos = "$tmpDir\img\logos"
$dstLogos = "$dir\public\img\logos"
if (Test-Path $srcLogos) {
    if (-Not (Test-Path $dstLogos)) { New-Item -ItemType Directory $dstLogos | Out-Null }
    Get-ChildItem $srcLogos -File | ForEach-Object { Copy-Item $_.FullName "$dstLogos\" -Force }
    $n = (Get-ChildItem $srcLogos -File).Count
    Write-Host "    OK: $n logo(s) restaurado(s)"
} else { Write-Host "    Sin logos en el backup" -ForegroundColor Gray }

# ── Restaurar imágenes de productos ──────────────────────────
Write-Host ">>> Restaurando imágenes de productos..." -ForegroundColor Cyan
$srcProds = "$tmpDir\img\productos"
$dstProds = "$dir\public\img\productos"
if (Test-Path $srcProds) {
    if (-Not (Test-Path $dstProds)) { New-Item -ItemType Directory $dstProds | Out-Null }
    Get-ChildItem $srcProds -File | ForEach-Object { Copy-Item $_.FullName "$dstProds\" -Force }
    $n = (Get-ChildItem $srcProds -File).Count
    Write-Host "    OK: $n imagen(es) de productos restaurada(s)"
} else { Write-Host "    Sin imágenes de productos en el backup" -ForegroundColor Gray }

# ── Aplicar migraciones ──────────────────────────────────────
Write-Host ">>> Aplicando migraciones del nuevo esquema..." -ForegroundColor Cyan
& "$dir\.venv\Scripts\python.exe" -c "import app; print('    OK: Migraciones aplicadas')"
if ($LASTEXITCODE -ne 0) {
    Write-Host "  ERROR al aplicar migraciones. Revisá app.py." -ForegroundColor Red
    pause; exit 1
}

# ── Clave de seguridad (secret.key) ──────────────────────────
# El ZIP no trae secret.key (a propósito). Si la base importada es de otra instalación,
# sus contraseñas no funcionan aquí: se avisa, y la marca de la base NO se toca.
Write-Host ">>> Verificando la clave de seguridad..." -ForegroundColor Cyan
& "$dir\.venv\Scripts\python.exe" "$dir\app.py" --verificar-key
$keyDistinta = ($LASTEXITCODE -eq 3)

# ── Limpieza ─────────────────────────────────────────────────
Remove-Item $tmpDir -Recurse -Force -ErrorAction SilentlyContinue

# ── Resumen ──────────────────────────────────────────────────
Write-Host ""
Write-Host "============================================" -ForegroundColor Green
Write-Host "   Importacion completada!" -ForegroundColor Green
Write-Host "============================================" -ForegroundColor Green
Write-Host ""
if ($keyDistinta) {
    Write-Host "  ATENCION: los datos son de otra instalacion (otra clave de seguridad)." -ForegroundColor Yellow
    Write-Host "  Las claves de usuario no van a funcionar hasta copiar la secret.key de origen" -ForegroundColor Yellow
    Write-Host "  o restablecerlas con --restablecer-password (ver arriba)." -ForegroundColor Yellow
    Write-Host ""
}
Write-Host "  Backup de seguridad de la DB anterior:" -ForegroundColor White
Write-Host "  $bkDb" -ForegroundColor Gray
Write-Host ""
Write-Host "  Próximo paso: iniciá el servidor normalmente." -ForegroundColor White
Write-Host "   - Doble clic en 'Comedor & Bar' del escritorio" -ForegroundColor Yellow
Write-Host "   - O ejecuta reiniciar.bat" -ForegroundColor Yellow
Write-Host ""
pause
