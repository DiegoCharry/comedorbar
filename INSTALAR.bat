@echo off
chcp 65001 > nul
cd /d "%~dp0"
title Comedor ^& Bar - Instalacion

rem Instalacion en una PC nueva: Python (si falta), entorno .venv, dependencias,
rem accesos directos e inicio del servidor. No requiere permisos de Administrador.
rem Para acceso desde celulares usar despues "Habilitar acceso desde celulares.bat".

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar.ps1"
set "RC=%errorlevel%"

if not "%RC%"=="0" (
    echo.
    echo =============================================
    echo   ERROR: la instalacion no termino bien ^(codigo %RC%^).
    echo   Revisa los mensajes de arriba. Si falta internet, conectate
    echo   y volve a ejecutar INSTALAR.bat.
    echo =============================================
    echo.
    pause
)
exit /b %RC%
