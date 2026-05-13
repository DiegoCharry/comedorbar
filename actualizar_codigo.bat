@echo off
chcp 65001 > nul
cd /d "%~dp0"

echo.
echo =============================================
echo   Comedor ^& Bar  -  Empaquetar actualizacion
echo =============================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0_actualizar_codigo.ps1"

if errorlevel 1 (
    echo.
    echo   ERROR. Revisa los mensajes de arriba.
    pause
    exit /b 1
)

pause
