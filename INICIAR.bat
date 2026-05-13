@echo off
title Comedor-Bar
echo.
echo  ==========================================
echo   Sistema Comedor-Bar
echo  ==========================================
echo.

:: Verificar Python
python --version >nul 2>&1
if errorlevel 1 (
    echo  ERROR: Python no está instalado.
    echo  Instalar desde https://www.python.org
    pause
    exit /b
)

:: Instalar dependencias si hace falta
echo  Verificando dependencias...
pip install flask flask-cors --quiet

:: Abrir navegador después de 2 segundos
timeout /t 2 >nul
start "" http://localhost:3000

:: Iniciar servidor
echo.
echo  Servidor iniciado en http://localhost:3000
echo  Para detener: cerrar esta ventana
echo.
python app.py

pause
