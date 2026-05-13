@echo off
chcp 65001 > nul
cd /d "%~dp0"

echo.
echo =============================================
echo   Comedor ^& Bar  -  Reinicio limpio
echo =============================================
echo.

REM ── Regla de Firewall (una sola vez) ────────────────────────────────────────
netsh advfirewall firewall show rule name="ComerdorBar Puerto 3000" >nul 2>&1
if errorlevel 1 (
    echo [+] Creando regla de firewall para puerto 3000...
    netsh advfirewall firewall add rule name="ComerdorBar Puerto 3000" ^
        protocol=TCP dir=in localport=3000 action=allow >nul 2>&1
    if errorlevel 1 (
        echo     ADVERTENCIA: No se pudo crear la regla de firewall.
        echo     Para acceso desde celulares, ejecuta este bat como Administrador.
    ) else (
        echo     OK - Puerto 3000 habilitado en firewall
    )
) else (
    echo [+] Regla de firewall ya existe, OK
)

REM ── Matar todos los procesos Python en el puerto 3000 ───────────────────────
echo [1/3] Cerrando procesos anteriores en puerto 3000...

for /f "tokens=5" %%P in ('netstat -ano ^| findstr ":3000.*LISTENING" 2^>nul') do (
    echo       Terminando PID %%P...
    taskkill /PID %%P /F >nul 2>&1
)

timeout /t 2 /nobreak >nul

netstat -ano | findstr ":3000.*LISTENING" >nul 2>&1
if not errorlevel 1 (
    echo       ADVERTENCIA: El puerto 3000 sigue ocupado. Intentando de nuevo...
    for /f "tokens=5" %%P in ('netstat -ano ^| findstr ":3000.*LISTENING" 2^>nul') do (
        taskkill /PID %%P /F >nul 2>&1
    )
    timeout /t 2 /nobreak >nul
)

echo       OK

REM ── Verificar entorno virtual ───────────────────────────────────────────────
echo [2/3] Verificando entorno virtual...

if not exist ".venv\Scripts\python.exe" (
    echo ERROR: No se encontro el entorno virtual ^(.venv^).
    echo Ejecuta primero:  instalar.ps1
    echo.
    pause
    exit /b 1
)

echo       OK

REM ── Iniciar servidor ────────────────────────────────────────────────────────
echo [3/3] Iniciando servidor...

start "" ".venv\Scripts\python.exe" app.py

timeout /t 2 /nobreak >nul

netstat -ano | findstr ":3000.*LISTENING" >nul 2>&1
if errorlevel 1 (
    echo.
    echo ERROR: El servidor no arranco. Revisa que app.py no tenga errores.
    pause
    exit /b 1
)

echo       OK

REM ── Mostrar IP de red ────────────────────────────────────────────────────────
echo.
echo =============================================
echo   Servidor iniciado!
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
echo   Abriendo navegador...
echo.

start "" "http://localhost:3000"

echo   Podes cerrar esta ventana.
echo   Para apagar el servidor usa el boton en el sistema.
echo.
timeout /t 8 /nobreak >nul
