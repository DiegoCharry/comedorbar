@echo off
:: Habilita el acceso desde celulares/tablets en la red local,
:: creando una regla de firewall para el puerto del sistema (CB_PORT; 3000 si no esta definido).
:: Requiere permisos de Administrador: si no los tiene, se auto-eleva via UAC.

net session >nul 2>&1
if %errorlevel% neq 0 (
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

set "PUERTO=%CB_PORT%"
if "%PUERTO%"=="" set "PUERTO=3000"
set "RULE_NAME=ComerdorBar Puerto %PUERTO%"

netsh advfirewall firewall show rule name="%RULE_NAME%" >nul 2>&1
if %errorlevel% neq 0 (
    netsh advfirewall firewall add rule name="%RULE_NAME%" protocol=TCP dir=in localport=%PUERTO% action=allow >nul
    echo.
    echo Regla de firewall creada.
) else (
    echo.
    echo La regla de firewall ya existia.
)

echo Acceso desde celulares habilitado ^(puerto %PUERTO%^).
echo.
pause
