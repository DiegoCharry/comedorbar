@echo off
chcp 65001 > nul
cd /d "%~dp0"

echo.
echo =============================================
echo   Comedor ^& Bar  -  Iniciar servidor
echo =============================================
echo.

REM Sin instalacion previa no hay entorno de Python: ofrecer instalar.
REM (Bloques separados a proposito: un "exit /b" dentro del mismo bloque que un
REM "call" pierde el codigo de salida en cmd. Sin etiquetas/goto: el repo guarda LF.)
set "CB_INSTALO="
if not exist "%~dp0.venv\Scripts\python.exe" (
    echo   El sistema todavia no esta instalado en esta PC
    echo   ^(falta la carpeta .venv^).
    echo.
    echo   Hay que ejecutar INSTALAR.bat una vez antes de usar INICIAR.bat.
    echo.
    choice /c SN /m "  Ejecutar INSTALAR.bat ahora"
)
if not exist "%~dp0.venv\Scripts\python.exe" if errorlevel 2 (
    echo.
    echo   Cancelado. Ejecuta INSTALAR.bat y despues INICIAR.bat.
    echo.
    pause
    exit /b 1
)
if not exist "%~dp0.venv\Scripts\python.exe" (
    set "CB_INSTALO=1"
    call "%~dp0INSTALAR.bat"
)
REM INSTALAR ya inicia el servidor: salir con su codigo de salida.
if defined CB_INSTALO exit /b %errorlevel%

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
echo   Para usarlo desde celulares o tablets, ejecuta UNA VEZ
echo   "Habilitar acceso desde celulares.bat" ^(pide permiso de Administrador^).
echo.
echo   Podes cerrar esta ventana.
echo.
timeout /t 5 /nobreak >nul
