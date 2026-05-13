@echo off
chcp 65001 > nul
cd /d "%~dp0"
title Actualizar Comedor ^& Bar

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
"$base='http://localhost:3000'; $ErrorActionPreference='Stop';" ^
"Write-Host ''; Write-Host '  ╔═══════════════════════════════════╗' -ForegroundColor Cyan;" ^
"Write-Host '  ║    Actualizador Comedor & Bar     ║' -ForegroundColor Cyan;" ^
"Write-Host '  ╚═══════════════════════════════════╝' -ForegroundColor Cyan; Write-Host '';" ^
"Write-Host '  Verificando servidor...' -ForegroundColor Gray;" ^
"try { $null = Invoke-WebRequest -Uri ($base+'/api/local-ip') -UseBasicParsing -TimeoutSec 3 }" ^
"catch { Write-Host '  ERROR: El servidor no esta corriendo.' -ForegroundColor Red; Write-Host '  Inicialo primero con INICIAR.bat' -ForegroundColor Yellow; Read-Host '  Presiona Enter para salir'; exit }" ^
"Write-Host '  Servidor OK' -ForegroundColor Green; Write-Host '';" ^
"$user = Read-Host '  Usuario admin';" ^
"$passRaw = Read-Host '  Contrasena' -AsSecureString;" ^
"$pass = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($passRaw));" ^
"Write-Host '';" ^
"try {" ^
"  $body = ConvertTo-Json @{usuario=$user; password=$pass};" ^
"  $resp = Invoke-WebRequest -Uri ($base+'/api/login') -Method POST -Body $body -ContentType 'application/json' -SessionVariable s -UseBasicParsing;" ^
"  $d = $resp.Content | ConvertFrom-Json;" ^
"  if ($d.error) { Write-Host ('  ERROR: '+$d.error) -ForegroundColor Red; Read-Host '  Enter para salir'; exit }" ^
"  if ($d.rol -ne 'admin') { Write-Host '  Solo el administrador puede actualizar.' -ForegroundColor Red; Read-Host '  Enter para salir'; exit }" ^
"  Write-Host '  Sesion iniciada como' $d.nombre -ForegroundColor Green;" ^
"} catch { Write-Host ('  Error al iniciar sesion: '+$_.Exception.Message) -ForegroundColor Red; Read-Host '  Enter para salir'; exit }" ^
"Write-Host '';" ^
"Write-Host '  Consultando GitHub...' -ForegroundColor Gray;" ^
"try {" ^
"  $chk = (Invoke-WebRequest -Uri ($base+'/api/update/check') -WebSession $s -UseBasicParsing).Content | ConvertFrom-Json;" ^
"} catch { Write-Host ('  Error al consultar GitHub: '+$_.Exception.Message) -ForegroundColor Red; Read-Host '  Enter para salir'; exit }" ^
"Write-Host ('  Version local:  ' + $chk.version_local) -ForegroundColor White;" ^
"Write-Host ('  Version remota: ' + $chk.version_remota) -ForegroundColor White;" ^
"Write-Host '';" ^
"if (-not $chk.hay_update) { Write-Host '  Ya tenes la ultima version. No hay nada que actualizar.' -ForegroundColor Green; Write-Host ''; Read-Host '  Enter para salir'; exit }" ^
"Write-Host ('  Nueva version disponible: ' + $chk.version_remota) -ForegroundColor Yellow;" ^
"if ($chk.nombre) { Write-Host ('  ' + $chk.nombre) -ForegroundColor Gray }" ^
"Write-Host '';" ^
"$conf = Read-Host '  Deseas actualizar ahora? (s/n)';" ^
"if ($conf -ne 's' -and $conf -ne 'S') { Write-Host '  Actualizacion cancelada.' -ForegroundColor Gray; Read-Host '  Enter para salir'; exit }" ^
"Write-Host '';" ^
"Write-Host '  Descargando e instalando...' -ForegroundColor Cyan;" ^
"try {" ^
"  $applyBody = ConvertTo-Json @{zipball_url=$chk.zipball_url; version=$chk.version_remota};" ^
"  $null = Invoke-WebRequest -Uri ($base+'/api/update/apply') -Method POST -Body $applyBody -ContentType 'application/json' -WebSession $s -UseBasicParsing -TimeoutSec 60;" ^
"} catch { Write-Host '  Actualizacion iniciada (el servidor se esta reiniciando)...' -ForegroundColor Yellow }" ^
"Write-Host '';" ^
"Write-Host '  Esperando que el servidor vuelva...' -ForegroundColor Gray;" ^
"$ok = $false; for ($i=0; $i -lt 20; $i++) { Start-Sleep 2;" ^
"  try { $null = Invoke-WebRequest -Uri ($base+'/api/local-ip') -UseBasicParsing -TimeoutSec 2; $ok=$true; break } catch {} }" ^
"if ($ok) { Write-Host '  Servidor reiniciado correctamente.' -ForegroundColor Green; Write-Host '  Actualizacion completada a version' $chk.version_remota -ForegroundColor Cyan }" ^
"else { Write-Host '  Timeout: revisa el servidor manualmente.' -ForegroundColor Red }" ^
"Write-Host ''; Read-Host '  Presiona Enter para cerrar'"
