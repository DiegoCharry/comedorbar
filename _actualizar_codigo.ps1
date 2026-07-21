$src  = Split-Path -Parent $MyInvocation.MyCommand.Path
$fecha = Get-Date -Format "yyyy-MM-dd"
$zip  = "$src\actualizacion_$fecha.zip"

# Lista completa de archivos a empaquetar (ruta relativa desde la raiz del proyecto)
$archivos = @(
    "app.py",
    "requirements.txt",
    "db\schema.sql",
    "public\index.html",
    "public\css\app.css",
    "public\js\app.js",
    "public\js\api.js",
    "public\js\ui.js",
    "public\js\log.js",
    "public\js\pages\bar.js",
    "public\js\pages\caja.js",
    "public\js\pages\config.js",
    "public\js\pages\delivery.js",
    "public\js\pages\gastos.js",
    "public\js\pages\mesas.js",
    "public\js\pages\pedido.js",
    "public\js\pages\productos.js",
    "public\js\pages\reporte.js",
    "public\js\pages\reservas.js",
    "instalar.ps1",
    "reiniciar.bat",
    "build.bat",
    "exportar_datos.ps1",
    "importar_datos.ps1",
    "actualizar_codigo.bat",
    "_actualizar_codigo.ps1",
    "Habilitar acceso desde celulares.bat"
)

Write-Host "[1/2] Verificando archivos..." -ForegroundColor Cyan

$faltantes = @()
foreach ($f in $archivos) {
    if (-Not (Test-Path "$src\$f")) { $faltantes += $f }
}
if ($faltantes.Count -gt 0) {
    Write-Host ""
    Write-Host "  ADVERTENCIA: estos archivos no se encontraron y no se incluiran:" -ForegroundColor Yellow
    $faltantes | ForEach-Object { Write-Host "    - $_" -ForegroundColor Yellow }
    Write-Host ""
}

Write-Host "[2/2] Generando ZIP..." -ForegroundColor Cyan

# Carpeta temporal con la misma estructura de directorios
$tmp = "$env:TEMP\cb_update_$(Get-Date -Format HHmmss)"
New-Item -ItemType Directory $tmp | Out-Null

foreach ($f in $archivos) {
    $origen  = "$src\$f"
    $destino = "$tmp\$f"
    if (-Not (Test-Path $origen)) { continue }
    $dir = Split-Path $destino -Parent
    if (-Not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
    Copy-Item $origen $destino
}

# Comprimir
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path "$tmp\*" -DestinationPath $zip -Force
Remove-Item $tmp -Recurse -Force

# Resultado
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zf  = [System.IO.Compression.ZipFile]::OpenRead($zip)
$n   = $zf.Entries.Count
$zf.Dispose()
$kb  = [math]::Round((Get-Item $zip).Length / 1KB)

Write-Host ""
Write-Host "============================================" -ForegroundColor Green
Write-Host "   ZIP generado correctamente" -ForegroundColor Green
Write-Host "============================================" -ForegroundColor Green
Write-Host ""
Write-Host "  Archivo : $(Split-Path $zip -Leaf)" -ForegroundColor White
Write-Host "  Archivos: $n" -ForegroundColor Gray
Write-Host "  Tamanio : $kb KB" -ForegroundColor Gray
Write-Host ""
Write-Host "  Para aplicar en la PC destino:" -ForegroundColor White
Write-Host "   1. Copiar el ZIP a la carpeta raiz del sistema" -ForegroundColor Yellow
Write-Host "      (la carpeta que contiene app.py)" -ForegroundColor Yellow
Write-Host "   2. Clic derecho en el ZIP > Extraer aqui" -ForegroundColor Yellow
Write-Host "      Confirmar reemplazar todos los archivos" -ForegroundColor Yellow
Write-Host "   3. Ejecutar reiniciar.bat" -ForegroundColor Yellow
Write-Host ""

# Abrir el explorador seleccionando el ZIP
$explorerArg = "/select," + $zip
Start-Process "explorer.exe" -ArgumentList $explorerArg
