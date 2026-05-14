@echo off
cd /d "%~dp0"
echo Iniciando Comedor ^& Bar (modo visible)...
echo Para cerrar el servidor usa el boton Apagar en la app.
echo.
start "" "http://localhost:3000"
timeout /t 2 /nobreak >nul
.venv\Scripts\python.exe app.py
pause
