@echo off
chcp 65001 > nul
cd /d "%~dp0"

REM Se corre en la PC de desarrollo. Prueba todo y, si pasa, sube master a GitHub.
REM En el servidor se baja con "Actualizar servidor.bat".

set PYTHON=servidor\.venv\Scripts\python.exe

for /f "delims=" %%r in ('git branch --show-current') do set RAMA=%%r
if not "%RAMA%"=="master" (
    echo.
    echo Estas en la rama "%RAMA%". A produccion se sube solo master.
    echo Primero unila a master.
    echo.
    pause
    exit /b 1
)

git diff --quiet HEAD
if errorlevel 1 (
    echo.
    echo Hay cambios sin guardar en archivos del proyecto. Guardalos con un commit
    echo antes de subir, o no van a viajar.
    echo.
    pause
    exit /b 1
)

echo Probando el servidor...
"%PYTHON%" -m pytest servidor\tests -q --rootdir servidor
if errorlevel 1 (
    echo.
    echo Fallaron pruebas. No se sube nada.
    echo.
    pause
    exit /b 1
)

echo.
echo Probando la web del celular...
pushd servidor\movil
node --test > nul
if errorlevel 1 (
    popd
    echo.
    echo Fallaron las pruebas de la web del celular. No se sube nada.
    echo.
    pause
    exit /b 1
)
popd

echo.
echo Subiendo a GitHub...
git push origin master
if errorlevel 1 (
    echo.
    echo No se pudo subir. El motivo esta unas lineas mas arriba.
    echo.
    pause
    exit /b 1
)

echo.
echo Listo: produccion actualizada.
git log --oneline -1
echo En el servidor, hace doble clic en "Actualizar servidor.bat".
echo.
pause
