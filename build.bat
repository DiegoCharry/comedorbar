@echo off
chcp 65001 > nul
cd /d "%~dp0"

echo.
echo =============================================
echo   Comedor ^& Bar  -  Compilador de ejecutable
echo =============================================
echo.

REM ── Verificar entorno virtual ───────────────────────────────────────────────
if not exist ".venv\Scripts\python.exe" (
    echo ERROR: No se encontro el entorno virtual ^(.venv^).
    echo Ejecuta primero:  instalar.ps1
    echo.
    pause
    exit /b 1
)

REM ── Instalar PyInstaller y dependencias de build ────────────────────────────
echo [1/4] Instalando herramientas de compilacion...
".venv\Scripts\pip.exe" install ^
    pyinstaller ^
    pyinstaller-hooks-contrib ^
    --quiet --upgrade
if errorlevel 1 ( echo ERROR instalando PyInstaller. & pause & exit /b 1 )
echo       OK

REM ── Limpiar builds anteriores ───────────────────────────────────────────────
echo [2/4] Limpiando builds anteriores...
if exist "dist\ComerdorBar" rmdir /s /q "dist\ComerdorBar"
if exist "build"             rmdir /s /q "build"
if exist "ComerdorBar.spec"  del /q "ComerdorBar.spec"
echo       OK

REM ── Compilar ────────────────────────────────────────────────────────────────
echo [3/4] Compilando ^(puede tardar 3-6 minutos^)...
echo.

".venv\Scripts\pyinstaller.exe" ^
    --name "ComerdorBar" ^
    --icon "logo.ico" ^
    --noconsole ^
    --add-data "public;public" ^
    --hidden-import "flask" ^
    --hidden-import "flask_cors" ^
    --hidden-import "PIL" ^
    --hidden-import "PIL.Image" ^
    --hidden-import "PIL.JpegImagePlugin" ^
    --hidden-import "PIL.PngImagePlugin" ^
    --hidden-import "PIL.GifImagePlugin" ^
    --hidden-import "PIL.BmpImagePlugin" ^
    --hidden-import "PIL.WebPImagePlugin" ^
    --hidden-import "PIL.IcoImagePlugin" ^
    --hidden-import "openpyxl" ^
    --hidden-import "openpyxl.cell._writer" ^
    --hidden-import "win32print" ^
    --hidden-import "win32api" ^
    --hidden-import "win32con" ^
    --hidden-import "win32com" ^
    --hidden-import "win32com.client" ^
    --hidden-import "win32com.server.policy" ^
    --hidden-import "pywintypes" ^
    --hidden-import "pythoncom" ^
    --collect-submodules "openpyxl" ^
    --collect-all "win32com" ^
    app.py

if errorlevel 1 (
    echo.
    echo ERROR: Fallo la compilacion. Revisa los mensajes de arriba.
    pause
    exit /b 1
)

REM ── Preparar carpetas de datos ──────────────────────────────────────────────
echo.
echo [4/4] Preparando carpetas de datos...
mkdir "dist\ComerdorBar\db"       2>nul
mkdir "dist\ComerdorBar\backups"  2>nul

REM Copiar ico al dist por si el shortcut lo necesita
copy /y "logo.ico" "dist\ComerdorBar\" >nul 2>&1

echo       OK

REM ── Resultado ───────────────────────────────────────────────────────────────
echo.
echo =============================================
echo   Compilacion exitosa!
echo =============================================
echo.
echo   Distribuible: dist\ComerdorBar\
echo.
echo   Para entregar al cliente:
echo     1. Copiá la carpeta  dist\ComerdorBar\  donde quieras
echo     2. Doble clic en     ComerdorBar.exe
echo     3. Se abre el navegador automaticamente en http://localhost:3000
echo.
echo   La base de datos y los backups quedan
echo   en la misma carpeta que el .exe
echo.
pause
