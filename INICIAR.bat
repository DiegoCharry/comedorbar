@echo off
chcp 65001 > nul
cd /d "%~dp0"

echo.
echo =============================================
echo   Comedor ^& Bar  -  Iniciar servidor
echo =============================================
echo.

REM Regla de Firewall (una sola vez)
netsh advfirewall firewall show rule name="ComerdorBar Puerto 3000" >nul 2>&1
if errorlevel 1 (
    netsh advfirewall firewall add rule name="ComerdorBar Puerto 3000" protocol=TCP dir=in localport=3000 action=allow >nul 2>&1
    if errorlevel 1 (
        echo [firewall] ADVERTENCIA: ejecuta como Administrador para acceso desde celulares.
    ) else (
        echo [firewall] Puerto 3000 habilitado OK
    )
) else (
    echo [firewall] OK
)

REM Cerrar procesos anteriores
echo [1/2] Cerrando procesos anteriores en puerto 3000...
for /f "tokens=5" %%P in ('netstat -ano ^| findstr ":3000.*LISTENING" 2^>nul') do (
    taskkill /PID %%P /F >nul 2>&1
)
timeout /t 1 /nobreak >nul
echo        OK

REM Iniciar servidor
echo [2/2] Iniciando servidor...
wscript.exe "%~dp0iniciar_oculto.vbs"
echo        OK

REM Mostrar IPs
echo.
echo =============================================
echo   Listo! Navegador abriendo...
echo =============================================
echo.
echo   Desde esta PC:   http://localhost:3000
for /f "tokens=2 delims=:" %%A in ('ipconfig ^| findstr /R "IPv4.*192\." 2^>nul') do (
    for /f "tokens=1" %%B in ("%%A") do (
        echo   Desde celular:   http://%%B:3000
        echo   Carta ^(QR^):      http://%%B:3000/carta
    )
)
echo.
echo   Podes cerrar esta ventana.
echo.
timeout /t 5 /nobreak >nul
